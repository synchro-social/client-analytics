# Trial version card: the clickable mockup (step 0)

Step 0 of [the plan](../../../plans/2026-11-trial-version-card/plan.md) (revision 34, merged as #2608). Design only:
a fictional card, no live reads or writes, no app code changed. The plan says nothing else is built until Sidney has
clicked through this and said yes (plan section 1, point 1; section 10, step 0).

**Open it:** `index.html` in a browser (or the Pages copy once merged). The bar at the top switches 1440 / 390 and
light / dark; the list on the left is every screen. `?s=<screen>&w=390&theme=dark` opens one screen directly.

## What it covers (the step 0 list of section 10)

| Surface | Screens |
|---|---|
| Calendar card | in review; a version with an inherited thumbnail and call to action ("Using Version A's thumbnail · follows A's approval", "Give Version B its own"); the tab menu; a new version with no link; a refused save; offline; the version on screen dropped; Drop of the card's version (Q-T line) and its refusal on a Scheduled card; the client's "Not this one"; Schedule and its gate; the date picker; Scheduled; "Starts now: the date has passed"; a send-back after Scheduled; waiting for the client's OK; the staff send-back dialog with "Needs the client's OK again"; Scheduled arriving from Production with a version unapproved; Production moved the video off Scheduled with Put back; the two strip lines for a person's move; Trial running; an edit during the trial; one version left; Pick the winner; a pick that did not finish (Finish / Put back); the winner; the Clear winner confirm (Sidney, 9 Nov) and after Clear; End the trial without a winner and after; the switch-off dialog (approved-only on a Scheduled card, greyed with the reason), trial off, switch-off with a winner, the Posted refusal; a dead thumbnail link; Notes per version with Whole post |
| Month and Week | one dot per version, the grid popover, trial running, after a winner; phone grid sheet with five versions |
| Client link | per part Approve and Ask for a change plus "Approve Version B", the version picker that offers only versions waiting for the client; the caption as "Ask for a change"; "Your team is updating Version B"; the Scheduled Approve-only view; after a winner |
| SMM Review tab | the queue per version; a version's parts with "Approve to Kasper" |
| Kasper | per part with Redo on the video row only; Drop of the card's version; history per version |
| Production | list row per version and its loading state; the parent; the video sub-issue (Column menu, Q-X; Assets rows with status and New cut ready; "Same link: press New cut ready"; Feedback & tweaks; "Moved by the SyncView trial (...)"); "Which version did you fix? B · C"; a person's move mapped to one version; the thumbnail sub-issue rows; Edit disabled while a pick is pending; after a winner |
| Today and Slack | "2 trials running: pick a winner", "date passed, trial not started", the editors' version line; the creative channel's "Version C needs tweaks" (Q-Z) |

## Choices this mockup makes that Sidney should look at

1. **Where the tabs sit.** Plan 3.1: under the card-wide trial strip, above the picture, full width (688 part 2 put
   them on the picture). The pips sit under each label so three or four versions fit the 340 px card; five scroll.
2. **The grid shows a short word in each cell** (SMM, Kasper, Tweaks, ...), not only a coloured dot, so status is never
   colour alone. "·A" marks a part that follows Version A.
3. **The part bars at the bottom of the card** belong to the selected version and have no "Set all to" (Q5).
4. **Trial and lifecycle words** (Trial, Not chosen, Dropped, No winner) replace the pips on a tab.

## Screenshots

`screens/` holds Chromium shots at 1440 and 390 (light, one dark). WebKit is not installed in the build sandbox; the
build steps' browser tests run WebKit in CI as the existing trial suites do.
