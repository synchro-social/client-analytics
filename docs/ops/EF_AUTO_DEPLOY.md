# Edge Functions on merge

> **15 Dec 2026 (OPEN_REPAIRS 802, owner's decision): the Section 4 three deploy like every other function.**
> `production-write`, `deliverable-write` and `batch-write` are ordinary units of the merge lane: deployed in
> order (after `notify`, after the Linear-exit SQL preflight) and attested against the commit.
> **Undo for a bad release of the three: revert the merge**, and the merge lane deploys the old source again.
> The sealed Section 4 lane (`deploy-f27-section4-closures.yml`), its `capture` step, its rollback bundle and
> its fingerprint pins were deleted on 16 Dec 2026 (OPEN_REPAIRS 806), together with the seven per-group
> deploy buttons. Two workflows deploy functions now: this lane, and `deploy-single-function.yml` by hand.

## GitLab interim lane

**Off since 14 Dec 2026.** GitHub (`synchro-social/client-analytics`) is the home again and the merge lane
below deploys every function; `.gitlab-ci.yml` runs nothing. This section is kept as the record of how
functions were deployed from GitLab between 10 Nov and 14 Dec 2026 (`scripts/gitlab-ef-deploy.js`).

**What it does**

- `bom-check` (every merge request and every push to `main`, no secret): fails
  if any file under `supabase/functions` starts with a byte-order mark.
- `deploy-functions` (every push to `main`): picks every function whose folder,
  or any file it imports (the import walk of `scripts/ef-deploy-manifest.js`,
  which covers `_shared`), changed between the push's previous and new tip. Then,
  reading live state only: skips it if live already runs this commit's source;
  holds it if live `verify_jwt` is not `false`, if `supabase/config.toml` says
  `true`, or if live is not one of the last 40 `main` versions of that function
  (drift guard: never overwrite unmerged live work). It deploys the rest one at
  a time with Supabase CLI `2.109.0`, `--no-verify-jwt --use-api`, stops at the
  first failure, and attests each deployed function with
  `scripts/ef-fingerprint.js` (live source equals the commit, `verify_jwt=false`).
  A push that adds a migration without the `functions-cope-without-this` marker
  holds its functions.
- The token (`SUPABASE_ACCESS_TOKEN`, a protected project variable) only reaches
  `main` pipelines. The lane never prints it or the project ref.

**What it refuses** (printed as `REFUSED`, never deployed)

- `calendar-upsert` and `sample-review-upsert`: frozen.
- `production-write`, `deliverable-write`, `batch-write`: Section 4 needs the
  sealed-bundle lane, which is not ported. A push that changes one goes red.
  Exception (owner go, 30 Nov 2026): the MANUAL job may deploy `production-write`
  (list it in `.gitlab/deploy-functions.txt`); the live-source gate and the attestation
  still run, the sealed backup does not, and the automatic job still refuses it.
- Exception (owner go, 3 Dec 2026): the MANUAL job may deploy `production-comments` (list it in
  `.gitlab/deploy-functions.txt`) without the Linear-exit SQL preflight; the automatic job still refuses it.
- `linear-inbound`, `linear-outbound`: retired.
- `client-token-verify`: deliberately manual.
- `notify`, `production-comments`, `production-archive`, `client-onboarding`,
  `client-hubspot-sync`, `frameio-token`, `pto`, `hiring-applications`,
  `hiring-automation`: their GitHub lanes run a database safeguard first, which
  is not ported.

There is no Slack page and no "last successful run" catch-up: a red or held run
leaves its functions undeployed until someone runs the manual job.

**Run it by hand**: the project forbids user-defined CI variables (Settings,
CI/CD, Variables: minimum role to use pipeline variables is "no one"), and GitLab
applies that to a manual job's variables too (a play with `FUNCTIONS` returns
403). So the list lives in `.gitlab/deploy-functions.txt`, one name per line.
Merge a change to that file, then in GitLab, client-analytics, Build, Pipelines,
open the newest `main` pipeline and press play on `deploy-functions-manual`
(no variables). If variables are ever allowed again, `FUNCTIONS` (names
separated by spaces or commas) overrides the file. The same gates apply; a list
that names a refused function deploys nothing.

`notify` cannot go through this manual lane until the Linear-exit SQL preflight
is ported to it (the lane refuses it, and a list that names it deploys nothing).
Until then it is deployed by hand, as on 20 Nov 2026 for the trial version
card's change (OPEN_REPAIRS 734): run the SQL of
`scripts/linear-exit-deploy-preflight.js` read-only through the Supabase
connector, and only if every key is present and compatible, deploy `main`'s
`supabase/functions/notify/*.ts` and `_shared/staff-role-auth.ts` with the
connector's Edge Function deploy, `verify_jwt` off, then read the function back.

Since 2026-10-16 (session Conveyor) a change to an Edge Function goes live when it
merges to `main`. Nobody presses Run workflow for an ordinary change, and Sidney
runs nothing on his own machine.

- Lane: [`deploy-edge-functions-on-merge.yml`](https://github.com/synchro-social/client-analytics/actions/workflows/deploy-edge-functions-on-merge.yml)
- Policy (what is held, what stays manual, the order): `scripts/ef-auto-deploy-plan.js`
- Notice: `scripts/ef-auto-deploy-notice.js`
- Proof: `test/ef-auto-deploy.js` (unit lane)

## What one run does

1. **Validates first**, from the trusted default branch, with no secret and no
   script of the merge run: the commit must be on `main` and carry the attestor.
2. **Counts the changes since the last run that fully succeeded.** Not the last
   run that ran: a run that was red (a function held or failed) is not a starting
   point, so whatever it left undone is planned again by every later run until it
   is live (GitHub also drops a pending run when a newer one queues, so the push's
   own "before" is never enough). If the list of earlier runs cannot be read, the
   run fails instead of guessing. A function changed when its folder, or any file it imports, changed
   (the import walk of `scripts/ef-deploy-manifest.js`), or when its source
   fingerprint (`scripts/ef-fingerprint.js`) moved.
3. **Plans, with no secret.** Each changed function gets one decision:

   | Decision | Meaning |
   |---|---|
   | `deploy` | deployed by this run, in order, then attested |
   | `manual` | never automatic: `calendar-upsert` and `sample-review-upsert` (frozen), `linear-inbound`/`linear-outbound` (retired), `client-token-verify` (deliberate-manual). A warning in the run, not red |
   | `held` | not deployed this time; the summary says why and how to release it. The run is red and the owner relay is paged |
   | `already-live` | live already runs this commit's source; nothing to do |

4. **Gates on live state, read only** (the token is in that step only):
   - **Drift guard.** A function is deployed only if what is live now is a
     version that was on `main` (at the base of this run or one of the 40 newest
     function-touching commits). Something deployed from elsewhere is never
     overwritten; it is held instead. A brand-new function has nothing live and
     is deployed. A manual run skips this guard on purpose (a person chose it): its
     summary says "Drift guard: skipped" and its table marks any function whose
     live source was not a recent `main` version with `DRIFT`.
   - **Order across runs.** A function that must follow another (below) is
     deployed only when that other one is live at this commit's source. If the
     other one is in this plan, the order handles it; if it is not (a later merge
     touched only `production-comments`), its live source is read, and the
     follower is held until it matches.
   - **Already live.** Whatever held a function, if the live source already equals
     this commit's, it is `already-live` and nothing is done. (Not a function whose
     `supabase/config.toml` block says `verify_jwt = true`: that hold is never
     checked against live, because this lane only deploys JWT-off functions.)
   - **The safeguards the old per-group buttons ran**, the same reads, kept in
     the plan (`PRECONDITIONS` in `scripts/ef-auto-deploy-plan.js`): the onboarding,
     HubSpot sync and Frame.io keeper schema readbacks, `PTO_SCHEMA_CONTRACT`,
     the hiring source checks and contract test, and the Linear-exit native SQL
     preflight before `notify`, `production-write`, `production-comments` and
     `production-archive`.
   - **`verify_jwt`.** Every attested function is JWT-off and authenticates
     itself; a function whose `supabase/config.toml` block says
     `verify_jwt = true` is held.
5. **Deploys in order**, one function at a time, `--no-verify-jwt`, and stops at
   the first failure (nothing after it is deployed). The order where it matters
   is the Track-B one: `notify` before `production-write` (its wake calls the
   sender), and
   `production-write` before `production-comments` and `production-archive` (a
   new reader against the old gateway would mis-handle an edit as a create). If
   a function that must go first is held, the ones after it are held too.
6. **Attests** every function it deployed against the commit: live source equals
   the committed source, `verify_jwt=false`. This also runs when a later deploy
   failed, so what went live is always proved. Nothing is attested after a
   failed gate, because nothing was deployed.
7. **Reports**: a table in the run summary (function, decision, result, why and
   how to release), and on any failure or hold a page through the owner alert
   relay (`SLACK_ALERT_WEBHOOK`, the same relay the backup and the watchdog use).

## The Section 4 three

`production-write`, `deliverable-write` and `batch-write` are plain units of this lane since 15 Dec 2026
(OPEN_REPAIRS 802): each is planned, gated, deployed in order and attested like any other function, and a
hold on one no longer holds the other two. There is no pin to refresh and nothing to capture.

**Undo a bad release: revert the merge.** The revert is a merge that changes the function, so this lane
deploys the previous source and attests it.

The sealed lane that used to release them (`deploy-f27-section4-closures.yml` with `scripts/ef-auto-deploy-f27.sh`,
a live capture stored in a Shared Drive, and `restore-captured-prior-three`) was deleted on 16 Dec 2026
(OPEN_REPAIRS 806). It could not run on the new GitHub organisation (its two Drive secrets were never added
there) and nothing had dispatched it since 15 Dec. If the plan ever lists the old `@f27-section4` unit, the
deploy step refuses it and the run goes red.

## Migrations: how a held function is released

A merge that **adds** a file under `migrations/` or `supabase/migrations/` holds
every function it changed, because a function must not go live before the
column or table it needs. A `*.ROLLBACK.sql` file is not a migration for this
rule: it ships beside the migration it undoes and is never applied forward, so
it holds nothing (OPEN_REPAIRS 678, 3 Nov 2026; before that, an unmarked rollback file
held `client-profile-write` after its migration was live). Two lines near the
top of a migration file change that:

- `-- ef-auto-deploy: functions-cope-without-this` says the functions in this
  merge work without it (for example a new index, or a column the code checks
  for). Reviewers see it in the diff. The functions deploy at once.
  **Except `pto`:** the PTO rule still holds `pto` whenever a merge that
  changes it also changes a `migrations/*pto*.sql` file, marker or not, until
  the lane is run by hand with `migrations_applied=true` (#2488, 2 Nov 2026).
- `-- ef-auto-deploy-applied-when: select to_regclass('public.new_table') is not null`
  gives a one-statement read that answers `true` once it is applied. The gate
  runs it read-only (the same screen `scripts/repo-vs-live.js` uses); if every
  such migration answers `true`, the functions deploy.

A marker only counts when it is in the commit that ADDED the migration: the plan reads each migration as it
was in that commit, so a marker added in a later commit releases nothing (found 16 Dec 2026, when three
14 Dec migrations held two functions after their markers were added later). Put the line in the same PR.

Otherwise, **the SyncView supervisor**:

1. applies the migration in the Supabase SQL editor, as today, and reads it back;
2. opens [the lane](https://github.com/synchro-social/client-analytics/actions/workflows/deploy-edge-functions-on-merge.yml),
   Run workflow, branch `main`: `commit_sha` = the merge commit the summary
   names, `migrations_applied` = ticked, `functions` empty (or the held ones);
3. checks that the run is green and its table says `deployed` for each.

A manual run deploys what that one merge changed (or the functions named), with
every other check, including the order rule; it reports drift instead of
stopping (its summary says the drift guard was skipped and marks each function
with `DRIFT` when live was not a recent `main` version), because a person chose
it. It never deploys a commit that is not on `main`.

A migration holds only the functions its own merge changed, so a run that spans
several merges (after a red run) does not hold an unrelated function because an
earlier merge added a migration.

## Other holds

| Held because | Release |
|---|---|
| drift guard: live is not a recent `main` version | look at what is live, then run the lane by hand with `functions=<name>` |
| a safeguard failed (schema missing, `PTO_SCHEMA_CONTRACT`, hiring checks, Linear-exit preflight) | fix that, then run by hand with `commit_sha` |
| waits for a predecessor (in this plan, or live at an older source) | release the predecessor first (run this lane by hand with `functions=<predecessor>`), then run by hand |
| `verify_jwt = true` in config | deploy by hand after review |

## What Sidney does

Nothing for an ordinary merge. The `production` Environment already holds the
secrets this lane uses (`SUPABASE_ACCESS_TOKEN`, `SLACK_ALERT_WEBHOOK`,
`N8N_API_KEY`). If a run says one is missing, the run names it.

## Ways back

- **Stop automatic deploys at once:** disable the workflow (Actions, this lane,
  "..." menu, Disable workflow). `deploy-single-function.yml` still works by hand.
- **Undo a release:** revert the merge that changed the function. This lane
  deploys the previous source and attests it.
