# Agent Guide

**How a change ships (checks, who merges, previews, undo) is one page: `docs/ops/HOW_WE_SHIP.md`. Where an older section of this guide disagrees with it about shipping, that page wins.**

> **Owner clarification, 2026-09-19: WHAT THE PUBLIC REPOSITORY MUST PROTECT.** This
> repository is public. Protect **credentials, client names, client slugs, and
> share tokens**: none of these may be written into a tracked file, a commit
> message, or a PR. Ordinary filesystem paths, evidence locations, technical
> identifiers, and staff names are **not prohibited merely because they
> identify something**. A path or identifier that *contains* an actual protected
> value (a client slug inside a URL or file path, a token inside a query
> string) remains protected. This supersedes broader earlier hygiene
> instructions. Redactions already completed under those broader instructions
> stay as they are; they are not to be restored.

> **Owner clarification, 2026-09-14: PRESERVE NORMAL WORKFLOWS; REMOVE WEBSITE RELIANCE ON LINEAR.** Preserve existing expected Slack notifications, including urgent editor and urgent review requests. The owner did NOT request a blanket notification ban. Do not introduce migration announcements, new recipients/triggers, duplicate sends or unexpected messages. Approvals, comments and urgent actions must preserve normal behavior and save correctly without relying on Linear. The owner believes existing urgent messages already link to the SyncView/SyncLinear website instead of Linear; verify that behavior rather than treating it as unbuilt or already proven. During preparation, do not send live/test client messages, merge, deploy or activate services. Remove website-side Linear dependencies as needed while leaving everything inside Linear unchanged: account, data, credentials, billing and Linear-side integrations/webhooks. Do not alter n8n or unrelated external automations in this preparation. Identify website-side sync connections and any backend work necessary to preserve behavior; do not confuse disconnecting those with shutting down Linear. Earlier assistant-authored blanket notification prohibitions and blanket bans on disconnecting website-side sync were overinterpretations and are superseded. No file substitutions, deletion or link changes are authorized by treating access exceptions as lower priority.

> **Owner directive, 2026-09-14:** do not send anything to client Slack channels,
> including test messages. Reading the owner-designated roster and preparing
> destination mappings does not authorize sending. Do not infer permission to
> send from a later database-installation authorization. Delivery testing needs
> a separately approved internal TEST destination.

> **Scoped owner exception, 2026-09-14, browser verification only:** the owner
> approved recognizing the three expected missing native-field responses when
> the corresponding safe reduced-select read demonstrably succeeds. This is
> the sole exception to the identical-URL recovery rule below. Require the exact
> GET/400/42703 response and field message, configured backend origin, unchanged
> safe view/filters/pagination, a completed 2xx JSON-array fallback started after
> the failure within the bounded recovery window, and one-to-one failed-response
> to resource-console URL/time correlation. The fields are
> `clients.native_project_ids` and
> `production_deliverables_browser_v1.raw_attribution_project_id` /
> `raw_attribution_native_epoch`. Unknown, unrelated, malformed, pending or failed
> reads remain failures. Page errors and mutation guards remain unchanged.
> This authorizes no merge, deployment, production write or activation.

> **Scoped owner exception, 2026-09-12, preparation only:** the owner approved
> preparing narrow atomic-persistence changes inside Calendar/Samples, preserving
> existing URLs, payload compatibility, review links and tokenless access. Keep
> the original serving captures and repository 401 controls as immutable evidence.
> This permits no new authentication gate, merge, deployment, installation,
> production write or n8n execution. The owner also approved retaining verified
> native completion receipts while requiring zero work destined for Linear;
> see `docs/ops/LINEAR_EXIT_FINAL_SWITCH_DECISION_20260912.md` and canonical B5.

> ## ⛔ FROZEN — client write gate (owner directive, 2026-07-15). READ BEFORE TOUCHING WRITERS.
> The Edge Functions **`calendar-upsert`** and **`sample-review-upsert`** are **INTENTIONALLY
> UN-GATED** (open / tokenless) right now, by explicit owner decision, so that clients' existing
> review links keep saving approvals and comments. **DO NOT re-gate them, re-apply the F35
> write-auth lock, revert this, or "secure/clean up" them — not as a fix, a rollback, a
> follow-up, or a "permanent" hardening — without the owner's EXPLICIT affirmative approval in
> that same request.** Re-gating them while clients still hold pre-existing links silently
> `401`s every client's approvals/comments (this broke clients **twice** on 2026-07-15).
> Re-locking is permitted ONLY after **(a)** the owner says so affirmatively **AND (b)** every
> active client has been re-issued and confirmed on a fresh link. **If you believe they should
> be re-gated: STOP and ASK THE OWNER FIRST — do not proceed until they say yes.** Full incident
> in `EXECUTION_LOG.md` (2026-07-15) and the F35 row of `ROLLBACK.md`.

This repo is a single-file SyncView app served from Cloudflare Pages (`syncview.synchrosocial.com`) from `index.html`,
which the GitHub workflow `.github/workflows/syncview-cloudflare-deploy.yml` builds from `src/index/` on every push to
`main` that touches the site (since 14 Dec 2026; GitLab is a backup copy only and the GitHub Pages workflow `pages-site.yml` was deleted on 16 Dec 2026).

index.html is a build output; edit src/index/ fragments and run npm run build:index, never edit index.html directly.
It is NOT committed (since 2026-10-15): never `git add` index.html, js/sv-*.js or src/index/INDEX.md (they are in
.gitignore and `npm run check:index` fails if one is tracked). Build before testing by hand; `node test/run-all.js`,
`qa/master.js` and `qa/run-probes.js` build first by themselves, and every CI job that reads the page builds it
through `.github/actions/build-index`.

Edge Functions go live on merge (`.github/workflows/deploy-edge-functions-on-merge.yml`, runbook
`docs/ops/EF_AUTO_DEPLOY.md`), in order and with the manual lanes' checks; a merge that adds a migration holds its
functions until the migration is applied.

**When telling the owner to run a GitHub Actions workflow, always give the
direct link to it** (owner directive, 2026-09-01, after being asked twice in
one session): `https://github.com/synchro-social/client-analytics/actions/workflows/<file>.yml`
— never just the workflow's display name in prose. He runs these by hand from
the Actions "Run workflow" UI, not `gh`; naming a workflow without the link
means he has to go find it himself every time.

**When a guard could go either way, choose PERMISSIVE (owner directive, 2026-08-27):
"I prefer things to be not strict than strict."** Said after a picker rule that
hid batches the server would have accepted. The asymmetry is the reason: an
over-strict client makes a working thing INVISIBLE, and an absence is the one
failure a user cannot debug or report accurately — it arrives as "it's not in
the list", which costs a day of investigation. An over-permissive client shows
the option and lets the server refuse, which is legible, actionable, and lands
in a message you can improve. So do not encode a guess about state the client
cannot see (project mappings, ownership, authority) as a refusal in the browser;
let the authority that can see it decide, and make its refusal say something
useful. This does not license writing without checks — server-side guards stay
fail-closed. It governs what the UI HIDES.

**Before building or polishing visible UI, read
`docs/features/UI_DESIGN_STANDARDS.md`.** Browser-native select menus, date
popups, and number spinners are not acceptable on branded surfaces; reuse the
documented SyncView controls and verify keyboard, tooltip, theme, and mobile
states as part of the feature, not as optional cleanup.

**New session? Read `docs/START_HERE.md` first**: one short page with the parts, where each
question is answered, how to check what is live, and the rules that protect clients.
Check `docs/truth/` before re-auditing anything; those docs are current-state,
updated in place, and drift-checked by `test/truth-sync.js`.

**Consult the vault FIRST — standing rule (owner directive, 2026-07-19).**
Before any substantive work — answering a question, planning a change, auditing,
or hunting for a fact — go through the vault instead of re-deriving from
scratch: `docs/FIND_ANYTHING.md` routes every question to its owning doc in
≤2 opens, including company-level truth (the Enterprise Atlas: `docs/ATLAS.md`
in the `synchrosocial` repo) and the numbered registers (F-/D-/OQ-/KQ-numbers).
The rule cuts both ways: a session that learns a durable fact the vault doesn't
hold updates the owning doc before it ends — consulting only stays cheap if
every session also deposits.

- **`docs/CLIENT_LIFECYCLE_MAP.md` here is the CANONICAL copy** (byte-mirror
  retired 2026-07-19). It maps the entire client lifecycle (traffic → booking →
  sales → onboarding → provisioning → samples → production). The
  `synchrosocial` repo keeps only a stub at the same path pointing here — edit
  ONLY this copy, never grow the stub back into a full mirror (the
  synchrosocial `atlas-freshness` CI guard fails loud if that happens). The
  path stays at `docs/CLIENT_LIFECYCLE_MAP.md` so existing links keep working —
  do not move it into a docs/ subfolder.

Repo layout is documented in `REPO_MAP.md` — when you add, move, or remove files,
update the map in the same change (`test/repo-map-sync.js` enforces it in CI).

**The test robots are part of the product (owner directive, 2026-07-17).** The
nightly E2E probes (`qa/probes/`, `qa/ef-writepath/`, driven by the harness libs
in `qa/`) simulate real staff and clients on the TEST client. If your change
affects how anything saves or loads, which transport/lane a client uses, a
runtime flag the page reads, or an endpoint the harness exercises:

1. **Run the affected probes on your branch BEFORE merge** — the nightly E2E
   workflows accept manual dispatch on any branch; smaller changes can run the
   relevant `node qa/probes/<probe>.js` subset directly.
2. **Update the harness in the same PR when the road moves.** The harness must
   keep simulating what REAL clients/staff experience (archetype: the 2026-07-17
   incident — #850 put the TEST client on the dark gateway lane, the probes were
   never told, and the nightly went red for a product behavior that was correct;
   see `EXECUTION_LOG.md` 2026-07-17). If your change deliberately makes the
   TEST client behave differently from real clients, the harness needs a
   matching decision, not silence.
3. **A change that leaves the nightly red is not finished** — either the probes
   are updated with it, or the PR explains exactly why the red is expected and
   what will clear it.

For the visible **SyncLinear** mirror (internal key/module `production`) polish:

- Keep the deliberate label/route split: the mirror tab's visible label is **SyncLinear** (owner, 2026-12-11; it was "Linear" from 2026-09-28 and "Production" from 2026-11-18), the same as its title/aria-label; it = `navProd` / `production` / `#production` with `?prod=1`; **Submit** = `navLinear` / `linear` / `#linear`. Never derive routing from the visible labels.
- Production is an authority-gated native mirror. Status, comment, due-date, and assignee controls may write only for a verified compatible role on a SyncView-authoritative team, plus the bounded active-TEST override. Linear-authoritative, missing/malformed authority, unsigned, and unsupported operations stay read-only and fail closed. Read back current runtime authority before acting; never treat a dated Linear/Linear snapshot as a permanent guarantee.
- Run `npm run test:prod-polish` for Production UI changes. It includes a locked live-read/zero-mutation lane and a fully mocked `production-write` capability lane, plus boot, structure, interaction, accessibility/focus, layout, behavior, and pixel coverage. Live-observation lanes may issue read-only requests; no suite may mutate a live backend. F105 repaired the stale post-#813 test epoch: locked row assertions select an explicit non-TEST row, layout follows the owner-ratified inline project-parent breadcrumb, and behavior tolerates a legitimately empty active-team fixture only after loaded state plus an independent owner-active row count prove it is empty. Recovered reads require exact eligible method+URL failure→success; each generic resource-console error additionally requires one-to-one URL/time correlation. Persistent, pending, unrelated, and unproven failures stay red, and mutation checks run after settling.
- Keep fixes tight and add tests for owner feedback such as stuck hover states, clipped dates, broken right-click behavior, scroll position, filter/display menus, and selection cleanup.
- Preserve URL/deep-link behavior for `?prod=1`, `team`, `view`, `client`, and `d` query params.
- Keep docs current: `docs/syncview-design/WIRED-PARITY.md`, `docs/audits/2026-07-09-production-foundation-audit.md`, `EXECUTION_LOG.md`, and `ROLLBACK.md`.

## BEFORE YOU HAND WORK OVER: `npm run ci:local` (owner, 2026-12-17)

Run `npm run ci:local` on your branch before you push for review, hand over a bundle, or say a change is done.
It runs what GitHub runs on a pull request, read from `.github/workflows/calendar-unit-tests.yml` so the list
never drifts: a merge check against `origin/main` (GitHub runs **no** checks on a conflicted pull request),
the build, the public-repo check, the unit suite, and every browser suite (phone ones at each width).
Fix every FAIL it prints, including phone suites you did not mean to touch: a shared change breaks them too.
It takes a while for everything; while working, run the related suites with `npm run ci:local -- --grep=word`,
and run it whole once before handing over. `--deep` adds the nightly suites. Never edit a test to make it pass
unless the behaviour it checks was changed on purpose, and say so in the commit.

## The Section 4 three deploy on merge; the sealed lane is gone

Since 2026-12-15 (OPEN_REPAIRS 802) `production-write`, `deliverable-write` and `batch-write` deploy through
`.github/workflows/deploy-edge-functions-on-merge.yml` like every other function, in order, and are attested
against the commit. Undo for a bad release: revert the merge.

The sealed lane (`deploy-f27-section4-closures.yml`), its in-run capture and its fingerprint pins were deleted
on 2026-12-16 (OPEN_REPAIRS 807). There is no capture, no bundle and no re-pin any more, so **never ask Sidney
to run a capture script, drag a bundle, or paste values, and never ask for or about his Supabase access
token.** `docs/ops/F27_SECTION4_CAPTURE_PLAYBOOK.md` describes the deleted lane and is history only.

## NEVER WRITE A HASH YOU DID NOT JUST READ IN FULL FROM A COMMAND'S OUTPUT

Owner-ratified 2026-09-16. A truncated or prefixed hash is for reading, never
for authoring. Reasoning and the incident behind it are in
`docs/ops/LINEAR_EXIT_JOURNAL.md`.

## A REWRITE IS NOT A REFACTOR. DIFF IT AGAINST WHAT IT REPLACES.

Owner-ratified 2026-09-16. Rewriting a file wholesale deletes every warning in
it by default and re-adds only what you remembered. Before shipping one, diff it
against the version it replaces and confirm each dropped constraint was dropped
on purpose; say which, and why, in the commit message. Reasoning and the
incident behind it are in `docs/ops/LINEAR_EXIT_JOURNAL.md`.

## A RUNNABLE BLOCK IS ONLY PREPARED IF IT HAS BEEN RUN AS WRITTEN. THAT INCLUDES ONE PASTED INTO CHAT.

Owner-ratified 2026-09-16. The whole point of a prepared block is that it can be
run at the keyboard **without reasoning**. One that needs a path corrected first
has defeated its own purpose, in the place where reasoning is most expensive.

So: execute it as written, from the place the instructions say to stand, before
handing it over. Absolute paths to the script as well as to its arguments.

**A block handed over in a message skips every check that work in the repository
gets** — it is not swept, not reviewed, not run. Put it on the page, then hand
over the page. **Relaying someone else's block unchecked is the same failure**;
passing it along is not a reason to skip reading it.

Where a script is private and cannot be read, its **own usage line is the
authority** for its argument list. Do not restate flags from memory and do not
guess them. Reasoning and the sweep behind it are in
`docs/ops/LINEAR_EXIT_JOURNAL.md`.

## A SEARCH PROVES WHAT IT FOUND. IT NEVER PROVES WHAT IT DID NOT FIND.

Owner-ratified 2026-09-16. "And that is all of them" is a separate claim from
"here is what I found", and it is usually the one part of a careful piece of
work that nobody checks.

Practical half: **when a search closes a set, run a second search of a different
shape and reconcile the two.** A clever pattern that matches the forms you
expect will find exactly those forms. On the guard-count sweep the clever regex
found one site; a dumb search for the bare number found nine. Reasoning and the
sweep are in `docs/ops/LINEAR_EXIT_JOURNAL.md`.

## A COMPOSITE CLAIM IS ONLY AS VERIFIED AS ITS WEAKEST PART.

Owner-ratified 2026-09-16. Before calling a claim verified, split it and label
each part: **read from the code**, or **assumed about the platform**. A verified
half lends its credibility to an unverified half bolted onto it, and the whole
thing then gets written down as checked. Reasoning and the incident behind it
are in `docs/ops/LINEAR_EXIT_JOURNAL.md`.

## A GATE WITH AN EXEMPTION LIST IS OFF FOR EVERYTHING ON THAT LIST. COUNT THE LIST.

Owner-approved 2026-09-16, from the line-ending finding in
`docs/ops/LINEAR_EXIT_JOURNAL.md`.

`git diff --check` is this repo's whitespace gate, and it honours
`.gitattributes`. That is normally the point. But `.gitattributes` now carries
**97 `-text` pins**, so the gate is silently off for **98 files**, and most of
them are not inert evidence — they are the exit installer's own executable
code (`scripts/linear-exit-install-operator.js` and its siblings, their tests,
their workers). A CRLF-to-LF flip on a pinned file was reproduced against this
branch: 13 lines changed, 13 bytes lost, `git diff --check` printed nothing and
exited 0.

Nobody decided to turn the gate off for 98 files. Each pin was added for a good
local reason, one at a time, and the exemption grew underneath the gate without
ever being the subject of a decision.

So, whenever you rely on a gate:

1. **Find its exemption mechanism.** Almost every gate has one — an attributes
   file, an ignore file, a skip list, an `if:` condition, a `// eslint-disable`.
2. **Count what it currently exempts, and look at what is in there.** A pin
   added for an evidence file and a pin added for live executable code look
   identical in the file.
3. **If the exempt set is not empty, the gate does not cover the repo.** Either
   the exemption is small enough to read in full, or there is a second check
   driven off the exemption list itself.

The second check must be **driven off the exemption list, never off a copy of
it.** A hand-maintained shadow list drifts from the thing it shadows, and it
drifts silently, which is the same failure again one level up.
`scripts/byte-pinned-line-ending-check.js` resolves its scope with
`git check-attr`, so it is correct the day someone adds a pin without thinking
about it.

## A SENTENCE DESCRIBING A PRECONDITION IS NOT A CHECK OF IT.

Owner-ratified 2026-09-16. Prose stating a precondition is the most convincing
possible way to fail to enforce it: it reassures the reader *and* the author
that the matter is handled, and it reads exactly like a guarantee while
guaranteeing nothing. When a document names a precondition, either something
must enforce it, or the document must say plainly that the reader is the
enforcement.

The discriminator matters as much as the rule — without it this flags every
sentence in `docs/ops/` and gets ignored:

| | verdict |
|---|---|
| prose precondition + a callee that enforces it | fine |
| prose precondition + a human decision nothing could check | fine, if the document says the reader is the check |
| prose precondition + an unguarded primitive | **defect** |

The incident: `LINEAR_EXIT_RECOVERY_PROCEDURE.md` said to branch from "the
current main" and then handed over a bare `git switch -c … origin/main`, which
uses whatever the local ref happens to hold. The fix added a guard **in front
of** the reviewed command rather than replacing it, and printed the resolved
commit so the reader can see what they actually branched from. Reasoning, the
two-shape sweep and its per-candidate verdicts are in
`docs/ops/LINEAR_EXIT_JOURNAL.md`.

## A NEW OR CHANGED TAB, BUTTON OR TOGGLE UPDATES THE TEAM GUIDE IN THE SAME PR

The [Team guide in `docs/ATLAS.md`](docs/ATLAS.md#team-guide-every-tab-button-and-switch)
is what the brain reads to answer a teammate's "how does X work in SyncView".
Any PR that adds, removes, renames or changes what a tab, button, toggle, mode
or runtime switch does updates that guide in the same PR, in plain English: what
it does, who sees it, what the client sees, and which switch it sits behind.
Flipping a switch's audience live (owner or supervisor) updates its line too.
The PR template carries the same checkbox.

## Two working rules learned the expensive way (2026-09-05)

Both cost a real defect on the same day, on the post-level asset work
(`OPEN_REPAIRS` 155). Neither is about this codebase; both are about how a
session works, which is why they live here rather than in the ledger.

### DO NOT MERGE INSIDE A REVIEW WINDOW

The Codex pass on this repo takes about four minutes and it earns its keep: on
one PR it found two P1s, one of which would have made the owner's very first
action — clearing a Frame folder — silently do nothing. The fix for those two
P1s was then merged **six seconds** after its PR opened, so no review ran on it,
and it shipped a fail-open that a second read caught only by luck.

So: open the PR, let the review finish, then merge. A green CI is not a review.
If a push follows a review, **the review does not re-run on it** — Codex triggers
on open, on ready-for-review, and on an explicit `@codex review` comment, not on
every push. After pushing a fix for a finding, ask for the re-review by name and
say which commit you want looked at.

The only thing that makes an instant merge tempting is that the change looks
small. Every one of the three defects found this day was in a change that looked
small.

### HOW MANY CODEX ROUNDS (owner, 2026-10-20)

Measured over every PR here that Codex reviewed (845; 771 got one round, 74 got
two or more, up to 41): serious P1 points kept arriving at about one per round
in the deep PRs, and smaller P2 points at about 0.9 per round. So:

- UI, display and flagged feature PRs stop at **2 rounds**. Leftover P2 points
  go to a GitHub issue or the change's note in `docs/ops/repairs/` as follow-ups, not into more fixes. A P1 fix
  pushed in round 2 still gets one re-check of that commit, and any PR that
  matches the next bullet (saving, permissions, migrations, Edge Functions) uses
  that bullet, whatever else it changes.
- PRs that change saving, permissions, migrations or Edge Functions have **no
  fixed cap**: keep going only while a round returns a P1 about lost data, wrong
  saves or permissions, and stop at the first round without one.
- P1s about docs, CI plans and tests get one fix pass; the rest are logged.

### MEASURE WITH THE KEY THE SHIPPED CODE USES

A count published in a comment, a ledger entry or a PR body is load-bearing here
— later sessions plan against it. On this change the first figures came from a
grouping that treated any row with children as a post root, while the shipped
code groups by immediate parent. The published numbers were wrong by 2.5× in the
scary direction (109 split posts, actually 44) and mis-stated the exposure they
were justifying (41, actually 8).

Nothing about the fix changed, but the correction cost a PR and the numbers had
already been written into six files. So: before quoting a measurement, derive it
with the **same key, filter and ordering the code uses**, and cross-check it
against one case you can name and verify by hand. If two methods disagree,
reconcile them before publishing either — the disagreement is the finding.
