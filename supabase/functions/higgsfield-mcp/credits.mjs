// ElevenLabs is a prepaid monthly credit plan, not pay per use, so its work
// never counts toward the monthly dollar cap (HF_MONTHLY_CAP_USD). The old
// dollar estimates in transcribe.mjs, isolate.mjs and music.mjs are only used
// to work out an estimate in credits; the row keeps est_cost_usd = 0 and the
// estimate sits in params.est_credits. The conversion is an estimate: ElevenLabs
// publishes no per-call credit figure for these tools.
export const USD_PER_1K_CREDITS = 0.3;
export const DEFAULT_MONTHLY_CREDITS = 300000;
export const WARN_SHARE = 0.8;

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

export function monthlyCredits(raw) {
  const n = Number(String(raw ?? "").trim());
  return n > 0 ? n : DEFAULT_MONTHLY_CREDITS;
}

// One line for the budget and team_usage: credits used this month against the plan.
export function creditsLine(used, limit) {
  const u = Number(used) || 0;
  const l = Number(limit) || DEFAULT_MONTHLY_CREDITS;
  const warn = u >= l * WARN_SHARE ? ` Warning: more than ${Math.round(WARN_SHARE * 100)} percent of the plan is used.` : "";
  return `ElevenLabs credits this month (estimate): ${fmt(u)} of ${fmt(l)}.${warn}`;
}

export const creditsOfRow = (row) => Number((row && row.params && row.params.est_credits) || 0);

// ElevenLabs is not dollar money: its reserves are checked against this ceiling, never the team's dollar cap.
export const NO_DOLLAR_CAP = 1e9;
