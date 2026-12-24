# How we ship a SyncView change

For the owner, the same in plain words: [How SyncView changes are checked and shipped now](https://claude.ai/artifact/6Q5wsGYveVGG7RZMS1EaqY) (the page opens for the owner only).

One page. Approved by the owner on 15 Dec 2026 (the plan: OPEN_REPAIRS 798, 799, 801, 802).
If another document disagrees with this page about how a change ships, this page wins and the other one is out of date: fix it in the same pull request.

## The three speeds

| Speed | What it is | Checks before merge | Who merges |
| --- | --- | --- | --- |
| **Light** | Words, docs, tests, comments | The fast tests (about 5 minutes) | The thread that made it, when green |
| **Normal (quick lane)** | A display change: layout, colours, wording, a page part that holds no write to the backend (the list is `test/fixtures/write-path-inventory.json`, kept complete by its own test), sign-in, permissions, the database, a function, the head or the build | The fast tests and the preview build (about 3 to 5 minutes). The browser walks run in the nightly run | The thread that made it, when green |
| **Careful** | Saving, sign-in, uploads, the database, Edge Functions, the check workflows, the build scripts | Everything, the slow walks too (about 16 minutes) | The supervisor, after one independent review |

An edited browser walk waits for the night too; adding a walk to the workflow edits the workflow, which is careful. One careful file in a pull request makes the whole pull request careful. A night failure is fixed the next morning (the morning check reads it); that is the price of the quick lane, and the preview you click is the human check.

Nobody picks the speed by hand. `scripts/ci-changes.js` reads the files of the pull request and decides (`isCarefulFile`), and the run summary says which jobs ran and why.

## The life of one change

1. **Branch and build.** Edit `src/index/` fragments, never `index.html`. Run the fast checks for what you touched before pushing.
2. **Open the pull request.** The checks start at once; there is no queue and no label.
3. **Look at it.** A pull request that changes the page gets a preview at `https://pr-<number>.syncview.pages.dev/`. It runs on the live backend, so use the test client for anything you save. For a visible change, show the owner the preview or screenshots before merge.
4. **Green means every check passed** on the exact commit you merge. A walk that fails gets one automatic second try; a walk that needed it is still a bug to chase (the run prints a warning).
5. **Merge** (squash). Light and Normal: the thread merges its own change. Careful: the supervisor merges after one independent review. Never merge on red, never skip or weaken a test to get green.
6. **Live.** The site publishes by itself on merge, and the run then opens ten pages on the real site, the test client's own link among them (`qa/live-look.js`, about 10 seconds). If that last step is red the new page is already live: open the site, and undo it if it is broken. Edge Functions deploy by themselves on merge, the saving functions too. A merge that adds a migration holds its functions until the migration is applied.
7. **Check it on the real site, then say it is live.** "Live" means merged, published, and seen working.
8. **Write it down once:** the pull request text says what and why; the supervisor's daily record gets one line. A change in how the system behaves also gets a logbook note (below).

## What runs when

- **Fewer runs (owner's go 18 Dec 2026, OPEN_REPAIRS 837).** A **draft** pull request runs no checks until it is marked ready for review, so open a pull request as a draft while it is still changing. A push to main whose files are exactly the files of the pull request that was just merged, when that pull request was green, runs nothing again (the `gate` job in the workflow decides; any doubt runs everything). **Batching rule:** push once when the work is ready, not after every small edit; every push to a ready pull request starts a full run.
- **Every pull request:** the fast tests and the preview build. A careful change (or one that edits a browser walk) also runs the browser walks its files can reach. `calendar-ci-result` reports on every pull request, quick or not.
- **No GitHub timers (Sidney, 16 Dec 2026).** The night run, the morning walk and the GitLab code copy are started by Supabase timers (`docs/ops/ROBOT_TIMERS.sql`) as manual runs. A push to main that changes only docs runs no checks.
- **Every night (08:23 UTC):** every walk, the slow ones too, and the wider review Gauntlet (two browsers). Nobody is paged; the supervisor's morning check (`docs/ops/MORNING_HEALTH.md`) reads the result and opens a fix the same morning.
- **Weekday mornings (11:30 UTC):** the morning walk, seven real flows on the live site with the test client.

## Undo

- **A page that is broken for people right now:** press [SyncView undo](https://github.com/synchro-social/client-analytics/actions/workflows/syncview-undo.yml), "Run workflow", and leave the boxes as they are. The release before the live one is back within a minute or two, with no build and no pull request, and the run ends with a look at the real site. To put a certain release back, type its commit; to see first what it would do, tick "Only say what would happen". Then **revert the merge**, because the next publish of main replaces the page again.
  - If a publish is running, wait for it to end first: GitHub keeps one waiting run only, so another merge behind it can push a waiting undo out. After pressing, see that the run started.
  - Only the page goes back. Edge Functions and the database stay as they are, so a release that needs a new function or column is undone with the two lines below.
  - Without GitHub: Cloudflare, Workers & Pages, `syncview`, Deployments, the three dots beside a release, "Rollback to this deployment". Cloudflare keeps 30 days of releases, and always the newest 100.
  - Forward again: run [SyncView Cloudflare deploy](https://github.com/synchro-social/client-analytics/actions/workflows/syncview-cloudflare-deploy.yml) by hand; it publishes main.
- A page change that can wait: revert the merge; the site publishes the old page.
- An Edge Function: revert the merge; the merge lane deploys the old source.
- A migration: its `*.ROLLBACK.sql`, applied by hand.

## Rules that stay

- The repository is public: no secrets, client names, client slugs, staff full names or share links anywhere in it.
- Change only the test client unless the owner names another.
- A red check is a bug until proven otherwise.
- A really big feature ships behind a runtime flag, on for the owner first. Normal fixes and polish ship to everyone.
- n8n workflows are never edited without the owner's go in that same request.

## The logbook

Anything that changes how the system behaves gets one note, in **its own small file**: `docs/ops/repairs/YYYY-MM-DD-few-words.md`, with `# Title` on the first line, then why, what changed, what is left, the tests and the undo. No number; refer to it by its file name. [How to write one](repairs/README.md). `node scripts/repair-notes.js <words>` searches all notes, old and new.

`OPEN_REPAIRS.md` holds notes 1 to 933 and is closed since 23 Dec 2026: everyone wrote to its end, so changes made at the same time clashed there. The safety checks refuse a new entry in it. If your branch still has one, move its text to a new file and take main's copy of `OPEN_REPAIRS.md`.

A small leftover from a review goes in a GitHub issue, not the logbook.
