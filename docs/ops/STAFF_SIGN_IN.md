# Personal staff sign-in

Every person gets their own sign-in, with their Google account, in place of the three shared role keys (admin, account manager, creative).
When somebody leaves, they are switched off on the team list and are out from the next request. Nobody else has to change anything.

Owner's go: 24 Dec 2026. Client links are not part of this and do not change.

## How it works

- **A personal pass** is a random key that belongs to one person. It starts with `svp_` and travels where the role key travels, in the
  `X-Syncview-Key` header. The database holds only its SHA-256 (`staff_passes`).
- **Every function that checks a role key** has its handler inside `withStaffPass(...)` (`supabase/functions/_shared/staff-pass.ts`). For
  a request with a pass it looks the pass up, checks the person is active on the team list, and gives the handler the same request with
  the role key of that person's role and that person's real name. The function's own check does not change.
- **A request without a pass is not touched**: role keys, client links and robots work as before, with no extra database read.
- **`key-verify`** reads a pass itself, also from the body, and answers with the pass's own person, whatever name was asked for.

| Pass | What it is | Ends |
| --- | --- | --- |
| `session` | One signed-in browser | 90 days after the person last opened SyncView |
| `robot` | A robot's own key | When it is cancelled |
| `code` | An emergency code that works without Google. It only opens the sign-in, never a function | When it is cancelled, or when the admin who made it is no longer an active admin. Sign-ins made with it end then too |

`staff_logins` says which Google account belongs to which person. It is its own table because the browser can read `team_members`.

## Signing in

`staff-sign-in` gives out the passes. The button on the page is Google's own (`101-google-sign-in.js.part`).

- **Google:** the browser brings a token signed by Google. The function checks the signature, that it was made for our client id, that it is
  fresh, and that Google itself runs the mailbox (Gmail, or the company's own Google account). Then the address must be in `staff_logins`. The
  first time, the Google account is tied to the person (`google_sub`): after that the account counts, not the address.
- **Emergency code:** works while Google does not. Only an admin signed in with Google can make one (staff menu, Emergency codes).
- **A new person:** `insert into public.staff_logins (member_id, email) values ('...', '...')`, address in small letters. Never in this
  public repository. **A person who changed Google account:** set `google_sub = null` and the new address.

**The switch** is the runtime flag `staff_google_sign_in`: `{"mode": "off" | "preview" | "on", "client_id": "...", "member_ids": [...]}`. Preview
is for the people listed only. Off hides the button and refuses new Google sign-ins; passes already given and codes keep working.

The client id is public. It belongs to the company's Google Cloud project; the site address must be listed there under Authorized
JavaScript origins, so the button does not work on preview addresses.

## What the answers mean

- **401 `staff_pass_not_valid`**: unknown, cancelled or ended pass, or a person who is switched off. The person has to sign in again.
- **503 `authorization_unavailable`**: the database did not answer twice, or a role key secret is missing. Nobody was refused; try again.

## Not covered

- `calendar-upsert` and `sample-review-upsert` are open on purpose and frozen (`AGENTS.md`). They are not changed.
- A few functions read a team member from the request body (`member_id`), as they always did. A signed-in person can still name a
  colleague there, inside their own role, like with a shared key.
- `syncview-session` can mark a guest login as staff for up to 8 hours, and that outlives switching a person off. Nothing uses it today;
  solve it before anything does.

## Cancel

- **A person:** switch them off on the team list (`team_members.active = false`). All their passes stop at once. This is a pause: switched on again, unexpired passes work again.
  After a stolen computer, or when somebody gets another Google account or comes back, also set `revoked_at` on all their passes and codes.
- **One pass:** `update public.staff_passes set revoked_at = now() where id = '...'`.

## The four steps, and the way back from each

1. **The server accepts passes.** Nothing visible. Back: revert the merge; the tables can stay.
2. **The Google button and the emergency codes**, behind a switch, for the owner first. Back: switch off.
3. **Robots get their own passes.** Back: give them the role key again. Each is a person on the team list whose name ends in "Robot"
   and who has no team: that keeps it out of every list where people pick a person.
   The review bot needs none: it works through SyncMate, whose server side reads the role key from the same secret (step 4 changes both at once).
4. **The shared role keys stop working for people:** the three secrets get new random values that nobody is told. The functions keep
   using them between themselves, so no code changes. Only on the owner's yes, after nothing signs in with them any more. Back: the old
   values. `ONBOARDING_STAFF_KEY` and `CREDENTIALS_STAFF_KEY` open some functions too, with no person behind them (client passwords,
   onboarding answers, filming plans, caption jobs, weekly reports): they go in the same step, after the automations that send them moved.

Tests: `test/staff-sign-in.js`, `docs/syncview-design/tests/google-sign-in-browser.js`, `test/staff-pass.js` (it also fails when a new function checks a staff key without accepting a pass), `test/key-verify-behavior.js`.
