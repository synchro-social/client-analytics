// Can this client's Instagram still be posted to? (Sidney, 23 Dec 2026; repairs/2026-12-23-hidden-posts-old-files-warnings.md). No network and no database here.
//
// Two signs, because Post For Me goes on calling an account "connected" after Instagram signed it out:
//   "disconnected"  Post For Me itself says so. Nothing can go out, so a new post is refused.
//   "signed_out"    the last post to this account failed because Instagram wants it connected again, and it has not been
//                   connected again since. A warning: the person may have just fixed it, and then says so.
// Since? Instagram's sign-in lasts 60 days from the day it was made or renewed, so one that ends later than 60 days after
// the failed post is newer than that post. Without a usable date the failure stands until a post goes out.

const clean = (v) => String(v == null ? "" : v).trim();
const SIGNED_OUT = /needs to be reconnected|access token|oauth|authentication failed/i;
// Instagram refusing a collab or a tagged name also calls itself an "OAuthException": that is a wrong name, not a lost sign-in.
const WRONG_NAME = /invalid user id|cannot tag user|2207018|2207066/i;
const SIGN_IN_MS = 60 * 86400000;
// When the network was asked: a scheduled post fails at its time, not when somebody first looked.
const askedAt = (row) => Math.max(Date.parse(clean(row && row.scheduled_for)) || 0, Date.parse(clean(row && row.created_at)) || 0);

/** account: Post For Me's GET /social-accounts/:id (null when it did not answer). rows: this account's settled posts.
 *  Answers { state: "" | "disconnected" | "signed_out", at }. */
export function accountHealth(account, rows) {
  if (clean(account && account.status).toLowerCase() === "disconnected") return { state: "disconnected", at: "" };
  const last = (rows || []).filter((r) => r && (r.status === "posted" || r.status === "failed")).sort((a, b) => askedAt(b) - askedAt(a))[0];
  if (!last || last.status !== "failed" || !SIGNED_OUT.test(clean(last.error)) || WRONG_NAME.test(clean(last.error))) return { state: "", at: "" };
  const at = askedAt(last), ends = Date.parse(clean(account && account.access_token_expires_at));
  if (Number.isFinite(ends) && ends > at + SIGN_IN_MS) return { state: "", at: "" };
  return { state: "signed_out", at: at ? new Date(at).toISOString() : "" };
}
export const DISCONNECTED_MSG = "This Instagram is not connected in Post for Me, so nothing can go out. Reconnect it there first.";
