# Edge Functions on merge

> **15 Dec 2026 (OPEN_REPAIRS 802, owner's decision): the Section 4 three deploy like every other function.**
> `production-write`, `deliverable-write` and `batch-write` are ordinary units of the merge lane now: deployed in
> order (after `notify`, after the Linear-exit SQL preflight) and attested against the commit. Nothing dispatches
> `deploy-f27-section4-closures.yml` any more; it stays as a by-hand tool and still needs its two Drive secrets,
> which the new GitHub organisation does not have. **Undo for a bad release of the three: revert the merge**, and
> the merge lane deploys the old source again. Everything below about the Section 4 lane, `capture` and the
> sealed rollback bundle describes that by-hand tool, not what a merge does. The pin test still asks for a re-pin
> in the same PR (`node scripts/ef-fingerprint.js <sha> --slugs=<slug> --expected-only`), but a stale pin no
> longer holds a deploy.

## GitLab interim lane

Since 10 Nov 2026 GitHub Actions cannot run (account suspended), so the GitHub
lanes below are **paused**; their safety rules still stand. Until a full port,
`.gitlab-ci.yml` with `scripts/gitlab-ef-deploy.js` deploys Edge Functions from
the GitLab project's `main`.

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

- Lane: [`deploy-edge-functions-on-merge.yml`](https://github.com/sidney-afk/client-analytics/actions/workflows/deploy-edge-functions-on-merge.yml)
- Policy (what is held, what stays manual, the order): `scripts/ef-auto-deploy-plan.js`
- Section 4 step: `scripts/ef-auto-deploy-f27.sh`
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
   | `f27-lane` | `production-write`, `deliverable-write`, `batch-write`: released by dispatching the Section 4 lane with `capture` (below) |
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
   - **The manual lanes' own safeguards**, the same reads: the onboarding,
     HubSpot sync and Frame.io keeper schema readbacks
     (`deploy-single-function.yml`), `PTO_SCHEMA_CONTRACT`
     (`deploy-pto-edge-functions.yml`), the hiring source checks and contract
     test (the hiring lanes), the Linear-exit native SQL preflight before
     `notify`, `production-comments`, `production-archive`
     (`deploy-onboarding-edge-functions.yml`).
   - **`verify_jwt`.** Every attested function is JWT-off and authenticates
     itself; a function whose `supabase/config.toml` block says
     `verify_jwt = true` is held.
5. **Deploys in order**, one function at a time, `--no-verify-jwt`, and stops at
   the first failure (nothing after it is deployed). The order where it matters
   is the Track-B one: `notify` before `production-write` (its wake calls the
   sender; the Section 4 lane also refuses unless `notify` is live), and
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

A merge that changes `production-write`, `deliverable-write` or `batch-write` must
re-pin that function's `*_SOURCE_SHA256` in `deploy-f27-section4-closures.yml` in
the same PR (`node scripts/ef-fingerprint.js <sha> --slugs=<slug> --expected-only`).
Without the pin the plan holds it, because that lane would refuse.

With the pin, this lane deploys `notify` first if it changed, then dispatches
[`deploy-f27-section4-closures.yml`](https://github.com/sidney-afk/client-analytics/actions/workflows/deploy-f27-section4-closures.yml)
with `operation=deploy-reviewed-release`, `confirm=DEPLOY_REVIEWED_F27_SECTION4_CLOSURES`,
`commit_sha` = main's tip and `capture` as both bundle inputs, and waits for it.
That lane, in one run: validates (`commit_sha` must be main's tip), **captures
the live three itself** (`scripts/f27-edge-source-rollback.js capture`, the same
script and format the owner's Windows capture used, cross-checked against an
independent live fingerprint read), stores the sealed bundle content-addressed
in the F27 Shared Drive root with an independent readback, fetches it back and
inspects it with the unchanged steps, and only then deploys and attests. The
sealed SHA-256 and byte length are in its summary; they are what a
`restore-captured-prior-three` needs. A failed forward is never retried forward.
The lane only accepts main's tip, and it does not look at the merges between
the planned commit and the tip. So this lane dispatches only at the planned
commit, or at a tip where nothing it plans from (functions, config, migrations,
the planner, the two lanes) changed since. If any of those changed, it dispatches
nothing and hands Section 4 to the run of the newer tip, which plans it with the
migrations and pins of every merge in between. That hand-over shows as a red run
that says so and pages nobody; the tip's run pages if it fails. If a merge slips
in during the dispatch, the lane refuses at validation, before any secret, and
the rule is applied again at the new tip.

The three are one group: if any one of them is held (its own migration, the
drift guard, a stale pin, a failed safeguard), all three are held, because the
Section 4 lane would deploy the held one too. Release the held one first.

**A manual Section 4 release uses `commit_sha` = main's tip** (Run workflow on
[the merge lane](https://github.com/sidney-afk/client-analytics/actions/workflows/deploy-edge-functions-on-merge.yml),
`functions` = the held ones, or the Section 4 lane itself with `capture`). A manual
run of an older commit, with function, migration or lane changes since, ends in
the hand-over above and nothing follows it: the summary says so and names the tip
to use. Nobody's push run takes over a manual one.

**When a Section 4 deploy fails, the run log says why.** Each deploy step prints
up to four `ef-deploy-reason:` lines: how far the CLI got (`stage:`) and its own
failure lines, allowlisted, redacted (never the project ref or a token) and capped
by `scripts/ef-deploy-public-reason.js`. Before any deploy, the lane pulls the
Edge Runtime bundler image itself, by a pinned digest, with retries, from
public.ecr.aws and then the same-digest copy on ghcr.io (the first real release,
run 38933979961 on 2026-10-16, failed in 1.6 s with no reason printed, the shape
of a throttled image pull; public.ecr.aws refused 13 of 15 anonymous reads of
that image the same day). A Supabase CLI bump must re-derive
`EXPECTED_EDGE_RUNTIME_TAG` and its digest in the lane; the pre-pull step fails
closed until it does.

Dry run of the capture: Run workflow on the Section 4 lane with
`operation=capture-only`, `confirm=CAPTURE_F27_SECTION4_PRIOR_THREE`, both bundle
inputs `capture`. It captures, seals, stores, fetches back and inspects, and
deploys nothing.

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

Otherwise, **Lighthouse**:

1. applies the migration in the Supabase SQL editor, as today, and reads it back;
2. opens [the lane](https://github.com/sidney-afk/client-analytics/actions/workflows/deploy-edge-functions-on-merge.yml),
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
| stale Section 4 pin | re-pin in a PR; its merge releases it |
| `verify_jwt = true` in config | deploy by hand after review |

## What Sidney does

Nothing for an ordinary merge. The `production` Environment already holds the
secrets this lane uses (`SUPABASE_ACCESS_TOKEN`, `SLACK_ALERT_WEBHOOK`,
`N8N_API_KEY`, and for the Section 4 lane `F27_PRIVATE_SHARED_DRIVE_ROOT_ID` and
`TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON`). If a run says one is missing, the run
names it.

## Ways back

- **Stop automatic deploys at once:** disable the workflow (Actions, this lane,
  "..." menu, Disable workflow). Every manual lane still works.
- **Undo the change:** revert the PR that added this lane. That brings back the
  `push:` triggers of the onboarding, PTO, thumbnail and description-image lanes
  and removes this one.
- **A Section 4 release to undo:** `restore-captured-prior-three` with the two
  values from that run's summary.
