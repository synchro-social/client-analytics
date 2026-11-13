# Trial version card, step 1a: the measurements and the rule sheet

Session Trialbuild, 9 Nov 2026. Step 1a of [the plan](plan.md) (section 10): measure, and write the rules down, before
any reader changes. Docs only. Every live read below was a counts-only `select` on the production database (no names,
no slugs, no row contents); "test" means the test client, "real" every other client.

## 1. Measured on 9 Nov 2026 (~17:30 UTC)

| What | Plan said (4 Nov) | Measured now | What it means for the build |
|---|---|---|---|
| Switch rows | 63 | 64 (58 test, 6 real) | |
| Enabled trial cards | 38 (33 test, 5 real) | 38 (33 test, 5 real) | unchanged |
| Version rows by letter | A 60, B 59, C 46, D 14, E 8, F 2, G 1 | A 64, B 62, C 49, D 17, E 9, F 2, G 1 | F and G: still 0 live, so the A to E cap hides nothing |
| Versions on trial | 4, all test | **4 test and 3 real** | Real cards with a version on trial decide **v1** (2.2), and the flag is test-only, so nothing changes for them. The plan's "all on the test client" is no longer true |
| Winners | 5, all test | 5, all test | unchanged |
| Real enabled cards by video status | 2 In Progress, 2 Kasper, 1 Posted | **3 Posted, 1 Scheduled, 1 Approved** | If the flag reached them today, **4 would decide v1 and 1 v2** (the plan expected 4 v2). Nothing to do now: the flag is test-only |
| Real enabled cards sent on whole (no SMM OK on any live version, status Kasper Approval or later) | not measured | 5 | The conversion in `decideRules` matters for real cards; tested in `test/trial-v2-logic.js` |
| Real enabled cards with Kasper off the route (no Kasper OK, status Client Approval or later) | not measured | 4 | Same |
| Enabled cards whose card link is a version other than A (the one-time settle, 2.2) | to count | **3, all test; 0 real** | The settle needs only its test (plan: "if none is, the settle needs only its test") |
| Enabled cards with no video work item | to count | **0** | "Link this card to Production first" (round 22 L3) has no real case today; it still ships with a test |
| Enabled cards with a graphic (thumbnail) work item | 6 | 1 test, 5 real | Per-version thumbnail rows (S5) appear only there |
| Enabled cards with a call to action | 0 | 0 | |
| Real live B to E versions with their own thumbnail or caption | 0 | 0 | Inheritance is the normal case |
| Versions the client passed on | 12 | 12 | |
| Version rows pointing at a work item that is not the card's own | must be 0 | **0** | B to E have no work items: holds |
| Video work items per enabled card | 1 | at most 1 | Holds |
| `trial_versions_v2` | test only | `{"clients": [test]}` | Every step stays behind it |
| `trial_reels_pages` | all | `{"all": true}` | Steps 1b and 1c reach every client (16.5): each ships v1 regression tests |
| The Posted robot (`calendar_auto_posted`) | "switch off" | on for **1 real client, not the test client** | The due() skip (3.4) must be live before the flag widens to that client. On the test client the robot never posts, so the tests run with the robot off for the test client, as 21.1 asks |
| `calendar_auto_posted_due()` mentions trials | — | no | The skip clause is new work (held migration before step 4 reaches the test client) |
| Which status bridge body is live | "read which" | **`migrations/2026-10-08-native-calendar-na-wins-one-client.sql`** (the live `production_native_calendar_status_project` has the N/A rule), even though that file's header still says NOT APPLIED | Read that body, not the 2026-10-01 text, when 2.2's bridge rules are checked |
| Browser key can read `deliverable_events.payload` (round 18 M5) | to measure | column SELECT granted to anon and authenticated; RLS is on | Production's `_prodLoadEventsFor` already selects `payload` under that policy, so the "Moved by the SyncView trial" line can be read in the page (step 4) |

## 2. The rule sheet (now code: `supabase/functions/trial-reels/v2.mjs`, PR for step 1a-bis)

- **Rules decision.** Decided once, on the first read under `trial_versions_v2`, by `trial_rules_decide` (only if null).
  These stay **v1**: Posted, Scheduled, or a version on trial or decided. A card version outside A to E also stays v1.
  Everything else is **v2**, with the conversion done in the same transaction. A null `rules` reads as v1 (21.5).
- **Counted** = live and not passed by the client.
- **A part's word** comes from its own record:
  - change open → Tweaks Needed;
  - video with no link → In Progress;
  - no SMM OK → For SMM Approval;
  - no Kasper OK and not `kasper_skipped` → Kasper Approval;
  - no client OK and `client_needed` → Client Approval;
  - otherwise Approved, unless the approved value no longer matches what is there now (21.3), which reads For SMM Approval.

  With `parts` null, the whole version follows its one status and stamps.
- **An inherited thumbnail or caption** (a version other than A, not the card's, with no value of its own) has no approval of its own: it reads Version A's part (16.4).
- **The gate (Schedule and Start):** every live version is approved by its parts or dropped. A passed version blocks. There must be at least two counted versions.
- **The placement value (`routeStatusFor`), per component:**
  - a winner gives Posted;
  - `scheduled_at` set, or any version on trial, gives Scheduled;
  - otherwise, over the counted versions, Tweaks Needed wins, then the least-advanced part;
  - no counted version gives no opinion.

  The card's own status is never read.
- **Who writes the placement:** only `trial-reels`, by the reconcile of 2.2 (step 4). No page pushes it.
- **Effective fields:**
  - v1 and null: `coalesce(version, card)`.
  - v2: the card's version reads the card.
  - v2, any other version: its own value, else Version A's. That is the card's column while A is the card's version (or before the settle), and A's row otherwise.

## 3. What step 1a did not re-verify, and where it is checked instead

The plan's reader and writer inventory (2.2, 3.6, 24) cites line numbers from early November. Those line numbers move.
This sheet does not re-read each one. **Every build step re-reads the sites it changes before changing them, and names
them in its PR.** Two things need a linked card and live work items, so they belong to the steps that change them:

- The work-item tests on a throwaway **linked** card (2.2 item 7, 3.6) need the reconcile, which is step 4.
- The `list_many` wall-time measurement (round 17 L6) needs the v2 reads, which are steps 1b and 2.
