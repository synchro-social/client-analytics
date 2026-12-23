# Start here

What a new session needs before it touches anything. This page holds only what stays true for months. It has no list of what is open,
live or switched on, because such lists went stale here; it says where to look instead. Where this page and the live system disagree,
the live system is right: fix the page in the same pull request.

## What SyncView is

The web app Synchro Social's team and clients work in, at `syncview.synchrosocial.com`: the posting calendar, sample and video review,
production work (the tab reads "SyncLinear", the code says `production`), workload, onboarding, leads and reports. Linear is gone;
SyncView is the main copy of the work. Files and tables with `linear` in the name are history or old names still in use.

## The parts, and where each lives

| Part | Where |
| --- | --- |
| The page | `src/index/`, about a hundred pieces joined in the order of `src/index/manifest.txt`. The built `index.html` and `js/` are not in git |
| Server functions | `supabase/functions/`, one folder each, on Supabase (project `uzltbbrjidmjwwfakwve`). A few live ones belong to `synchro-pipelines` |
| Database | Supabase Postgres. Changes are SQL files, most new ones in `supabase/migrations/`, the rest in `migrations/`. Merging does not apply them; the supervisor does |
| On and off switches | Rows in the table `syncview_runtime_flags` |
| Timers | Supabase `cron.job`. None run on GitHub |
| Automations outside | n8n (`synchrosocial.app.n8n.cloud`) still runs some saves, messages and onboarding steps. Google Sheets still feeds some analytics |
| Tests | `test/` (fast), `docs/syncview-design/tests/` and `qa/` (a real browser) |
| Checks and releases | `.github/workflows/`. The site is on Cloudflare Pages |

## Where a question is answered

- **Which screen, button or switch is this?** The team guide in [ATLAS.md](ATLAS.md).
- **Which file?** [REPO_MAP.md](../REPO_MAP.md). For the page, `src/index/INDEX.md` after a build.
- **What does the page call?** [truth/ENDPOINTS.md](truth/ENDPOINTS.md), held to the code by a test.
- **How does a part work?** [APP](truth/APP.md), [SUPABASE](truth/SUPABASE.md), [N8N](truth/N8N.md), [SHEETS](truth/SHEETS.md). The top of
  each says when somebody last read it against the live system.
- **A client's way from lead to production?** [CLIENT_LIFECYCLE_MAP.md](CLIENT_LIFECYCLE_MAP.md).
- **Why is it like this? Was it tried before?** `node scripts/repair-notes.js <words>` searches the logbook.
- **Which document covers a topic?** [DOCS_BY_TOPIC.md](DOCS_BY_TOPIC.md), or by question [FIND_ANYTHING.md](FIND_ANYTHING.md).
- **What is open, who is on it, what does the owner want next?** The supervisor's lane file, `supervisor/lanes/syncview.md` in the
  private `synchro-pipelines` repository, and the open pull requests.

Dated documents (`docs/plans/`, `docs/audits/`, `docs/independence/`, `docs/archive/`) say what was true that day.

## Check, do not trust

Before you say something is live, off, missing or not built, look:

| Question | Look at |
| --- | --- |
| Is my page change live? | `https://syncview.synchrosocial.com/version.json` changes with each publish; then open the page itself |
| Which functions run, which version? | The Supabase function list, or `node scripts/repo-vs-live.js` |
| Is a switch on? | `select key, value from syncview_runtime_flags` |
| Does a timer run? | `select jobname, schedule, active from cron.job` |
| Is the whole thing healthy? | `scripts/morning-health.sql`, read with [MORNING_HEALTH.md](ops/MORNING_HEALTH.md) |
| Was it merged? | `git log origin/main` |

## Make a change

1. Edit the pieces in `src/index/`, then `npm run build:index`. Never edit or commit `index.html`, `js/sv-*.js` or `src/index/INDEX.md`.
2. Test what you touched. `npm run ci:local` runs what the pull request will run; `node test/run-all.js` runs the fast tests.
3. Read [HOW_WE_SHIP.md](ops/HOW_WE_SHIP.md): checks, who merges, previews, undo. The site and the functions go live by themselves on merge.
4. Write one note as its own file in [ops/repairs/](ops/repairs/README.md).
5. Say "live" only after you saw it work on the real site.

## Rules that protect clients

- **This repository is public.** No client names, client slugs, staff full names, secrets or share links in code, tests, commits, pull
  requests or notes. After committing: `node scripts/repo-identity-exposure-check.js --diff=origin/main`.
- **Change only the test client's data** (`sidneylaruel`) unless the owner names another.
- **Never set a calendar status with raw SQL** on a card linked to production work: the two copies drift apart.
- **Never edit an n8n workflow** without the owner's go in that same request.
- **Never send anything to a client's Slack channel** without the owner's go, tests included.
- `calendar-upsert` and `sample-review-upsert` are open without a sign-in **on purpose**: old client links save through them. Do not lock
  them; it cut clients off twice.
- A database `revoke` names all four roles: `public`, `anon`, `authenticated`, `service_role`.

## The owner decided against these. Do not raise them again

- Replacing the Supabase publishable key.
- Rescuing the Linear archive.
- Closing the public reads of `workload_issues`, `workload_issues_native_v1` and `production_deliverables_browser_v1`. Any other new
  public read is a mistake.
- Making this repository private (not now).

The full rules are in [CLAUDE.md](../CLAUDE.md) and [AGENTS.md](../AGENTS.md); they win over this page.
