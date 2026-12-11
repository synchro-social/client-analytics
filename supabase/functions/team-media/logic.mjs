// team-media rules (2026-12-11): which files the staff-only /team page may open, and for how long.
// The files live in the private bucket syncview-team-media (the onboarding video and the page's app
// screenshots, which show real names); nothing in it is public and none of it is in the repository.
export const FN = 'team-media';
export const BUCKET = 'syncview-team-media';
export const SIGN_SECONDS = 3 * 60 * 60; // long enough to watch the video and read the page
export const ALLOWED_ROLES = ['admin', 'smm', 'creative'];
export const VIDEO = 'onboarding-720p.mp4';
const PICTURE = /^v[0-9]+\/[A-Za-z0-9]{1,40}\.jpg$/; // names like slackA and claudeB have capitals
export const MAX_PICTURES = 80;
// The pictures the page asks for, cleaned: only screenshot paths, no duplicates, at most MAX_PICTURES.
export function picturePaths(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const p of list) {
    const s = String(p == null ? '' : p);
    if (PICTURE.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= MAX_PICTURES) break;
  }
  return out;
}
