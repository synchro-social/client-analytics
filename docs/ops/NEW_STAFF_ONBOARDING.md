# New staff onboarding (admin / SMM / editor / designer)

The staff version of `docs/ops/NEW_CLIENT_ONBOARDING.md`: how a new hire gets into SyncView and Slack. It is the account
setup only. Training (tour, buddy, editing practice) is in the owner's new employee guide, not here.

Rewritten 2026-12-24 to remove the retired steps (Linear seat and API key, the Google Sheet roster tabs, the hand-kept
Workload list). Old versions are in git history.

**This repo is PUBLIC.** Never commit a new hire's full name, or any role key value, into this file or any file in this
repo. The real roster lives in the database table `team_members`, not in git. A bare first name is fine on its own; two or
more words that match a `team_members` row (active or not) will fail `scripts/repo-identity-exposure-check.js`.

## 1. Checklist

- [ ] Get: full name, email, role (`admin` / `smm` / `editor` / `designer`), and whether they get Time Off. A company
      email is the owner's call; some staff use a personal address and that is fine
- [ ] Invite them to Slack and note their Slack member ID (`U...`)
- [ ] Add their `team_members` row (§2)
- [ ] Account manager (`smm`): also add them to the manager list (§4)
- [ ] The owner gives them the shared role key for their tier, privately (§3)
- [ ] The owner gives them Claude and SyncMate access
- [ ] Time Off, only if they get it (§5)
- [ ] If they already have clients to take over, assign them (§6)
- [ ] Confirm it works (§7)

## 2. The `team_members` row

This row puts their name in SyncView's Staff sign in list. There is no admin screen or invite for it: it is inserted with
the Supabase service role (the table is read only for everyone else, on purpose).

```sql
insert into public.team_members (name, email, role, team, slack_user_id, active)
values ('<full name>', '<email>', '<role>', <team>, '<slack member id>', true)
returning id, name, email, role, team, active, created_at;
```

- `role`: exactly one of `admin`, `smm`, `editor`, `designer`.
- `team`: `'video'` for an editor, `'graphics'` for a designer, exactly. Without it the insert works but every assignment
  to them is refused. Use `null` for `admin` and `smm`.
- `slack_user_id`: **required for an editor.** The urgent tweak ping tags the card's editor with it and refuses with
  `urgent_editor_unavailable` without it. Optional for other roles.
- `linear_user_id`: leave it out. Linear is cancelled and new work does not need it. (Video or graphics work created before
  17 Sept 2026 can still refuse to be assigned to someone without one.)
- `default_for_team`: **designers only.** New graphics work goes to the one active designer with `true`; Create Post has no
  picker among designers. Exactly one may hold it: a second `true` breaks all graphics intake
  (`graphics_default_assignee_unavailable`). If the new hire replaces the current designer, flip both rows together. If they
  are an extra designer, leave it `false` and ask the owner how their work should reach them.

Workload reads its editors and designers from this table, so there is no list to edit in the code.

## 3. The role key

There is no personal password. Staff sign in is the person's name plus one shared key per tier (`ROLE_KEY_ADMIN`,
`ROLE_KEY_SMM`, `ROLE_KEY_CREATIVE`). The keys cannot be read back through any tool. Someone who already holds that tier's
key sends it to the new hire privately, never in a channel and never in this repo.

## 4. Account managers only: the manager list

The list of account managers is its own table, `social_media_managers`, separate from `team_members`. A new manager does
not appear in SyncView's manager picker until they are on it. Insert them with the service role:

```sql
insert into public.social_media_managers
  (slug, name, email, active, source, source_row_count, source_clients, slack_profile_url, synced_at, updated_at)
values ('<first name, lowercase letters only>', '<first name>', '<email>', true, 'syncview', 0, '[]'::jsonb,
        '<slack member id>', now(), now());
```

`slack_profile_url` holds the Slack member ID despite its name. The new client Slack setup uses it to invite the manager
to the client's `-creative` channel; while it is empty that setup waits.

The Google Sheet tabs "Social Media Managers" and "Clients Info" are old copies. Do not add anyone there.

## 5. Time Off (only if they get it)

The request form refuses (`pto_not_enabled`) until an admin sets them up in SyncView: sign in as admin, open the Time Off
admin panel, pick their name, set their real start date and tick the enabled box. Do it there, not with SQL, so balances
and history stay right.

## 6. Assigning clients

- **A client changing manager:** sign in to SyncView as admin and change the manager on that client in the Clients list.
  Then invite the new manager to the client's existing `{client}-creative` Slack channel by hand; the automatic setup does
  not run again for a client that already has a channel.
- **A brand new client:** follow `docs/ops/NEW_CLIENT_ONBOARDING.md`.

## 7. Confirm it works

- [ ] They can sign in: Staff sign in, their name, their tier's key
- [ ] Editor: their name shows in Create Post's editor list. A test urgent ping on a card of the **test client only** is
      worth doing once
- [ ] Designer: they show in Workload, and if they are the default designer, new graphics work reaches them
- [ ] Account manager: their name shows in the manager picker

A working sign in says nothing about Time Off or about being assignable, so check those separately.

## Where the rules live

| What | Where |
|---|---|
| Sign in and role keys | `supabase/functions/key-verify/index.ts`, `supabase/functions/_shared/staff-role-auth.ts` |
| Who can be assigned work | `supabase/functions/production-write/policy.mjs`, `assigneeEligibility()` |
| Default designer | `supabase/functions/production-write/index.ts`, `autoAssigneeForIntake()` |
| Urgent ping | `supabase/functions/production-write/index.ts`, `native_urgent_dispatch` |
| Manager list and assignment | `migrations/2026-10-02-roster-native.sql`, `smm_assign_client` |
| Time Off | `supabase/functions/pto/index.ts` |
| Workload's people | `migrations/2026-09-09-workload-native-roster.sql` |
