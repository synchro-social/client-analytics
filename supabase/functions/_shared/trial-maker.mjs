// Who made a trial version: the trial bot, or a person (Sidney, 21 Dec 2026: a change goes back to who made it).
// Plain JavaScript with no Deno parts (test/trial-maker-logic.js), read by trial-reels, trial-request and notify.
//
// The bot logs its versions itself, each with the hook it wrote and the video it worked on; a version staff add on the card
// has the video "card". Somebody can also log hooked versions by hand in the studio, so a row only counts as the bot's
// when its card has a trial request too (studio_trial_requests), which each reader looks up. Version A is the
// editor's own video, also when the bot logs a row for it.
const text = (v, max = 200) => String(v == null ? "" : v).trim().slice(0, max);

export function maybeBotMade(v) {
  return !!v && text(v.letter, 1).toUpperCase() !== "A" && !!text(v.video) && text(v.video) !== "card" && !!(text(v.hook) || text(v.hook_type));
}

// The clients the Claude trial bot works for: only the test client by default; the secret CLAUDE_TRIAL_BOT_CLIENTS (comma list of
// slugs, or "all") widens it without a code change.
export const BOT_DEFAULT_CLIENTS = ["sidneylaruel"];
export function botWanted(slug, list) {
  const s = text(slug, 80).toLowerCase();
  if (!s) return false;
  const raw = text(list, 2000).toLowerCase();
  const allowed = raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : BOT_DEFAULT_CLIENTS;
  return allowed.includes("all") || allowed.includes(s);
}
