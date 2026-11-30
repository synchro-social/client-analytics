# Projects Hub

The Projects section of the Hub, an admin-only page of its own at `syncview.synchrosocial.com/hub` (not in the Kasper tab; files in `hub/`, shared with the Ads section, see [ADS_HUB.md](ADS_HUB.md)) that shows the owner's ongoing projects and what is happening on each. The page is deliberately short: only the big picture projects are listed, as one row each (name, status, who it waits on, due date, one Next step line). Everything else sits behind a click or in a collapsed Minor section. The page is written once and draws whatever rows exist, so a new project, a new status word or a new labelled field needs no code change.

## Tables (migration `20261124170000_projects_hub.sql`)

Locked to `service_role`; no browser role can read or write them. RLS is on.

| Table | One row is | Columns the page uses |
| --- | --- | --- |
| `projects_hub_projects` | a project | `name`, `status` (free text), `owner`, `summary`, `details` (free-form object), `sort_order`, `archived` |
| `projects_hub_updates` | something that happened on a project | `project_id`, `body`, `kind`, `details`, `created_at` |
| `projects_hub_tasks` | a task, optionally on a project | `title`, `status` (free text), `owner`, `due_date`, `project_id`, `details`, `done_at` |

- Every key in a row's `details` object is shown as a labelled line. An `https://` value becomes a link; anything else is plain text.
- `status` words `active`, `on track`, `in progress`, `live`, `running` show green; `blocked`, `at risk`, `waiting`, `stuck` show red; every other word is grey. Any word works, and it also becomes a filter chip.
- A task is finished when its status is `done`, `completed`, `complete`, `closed` or `shipped`, or when `done_at` is set. Set `done_at` when finishing a task.
- A project with no update (and no edit) for 7 days gets a "quiet" mark unless its status is done, paused, on hold, idea, someday or backlog. This is what keeps the page honest: stale items show up instead of hiding.
- Retire a project with `archived = true`; do not delete it. Writing an update does not bump the project row, but the page reads the newest of the project's own edit time and its latest update.

## How the agent writes

With the service role key, straight into the tables (REST or SQL). Never put project text, client names or keys in the repo: the repo is public and all content lives in Supabase.

```sql
insert into projects_hub_projects (name, status, owner, summary, details)
values ('Example project', 'active', 'Owner', 'One line on why it exists', '{"Next step": "Do the thing"}');
insert into projects_hub_updates (project_id, body, kind) values ('<project id>', 'What happened', 'note');
insert into projects_hub_tasks (project_id, title, due_date) values ('<project id>', 'Task', '2026-12-01');
```

## Reading and go-live

`projects-hub-read` (GET, `x-syncview-key` of the admin role) returns `projects` (with their latest 30 updates), `tasks` (open ones plus those finished in the last 400 days) and `generated_at`, which the page shows as the Read stamp. It deploys on merge, but only after the migration is applied (`select to_regclass('public.projects_hub_projects') is not null;`). The page is live after the next site publish.

## Short page rules (26 Nov 2026, migration `20261126170000_projects_hub_minimal.sql`)

- New columns on projects: `importance` (`major` default, or `minor`), `waiting_on`, `priority` (high, medium, low), `due_date`, `done_at`, `link`, and a hidden unique `source_id` (the agent's match key; the read function never returns it).
- `importance = 'major'` is the main list (Big picture). `minor` goes in a collapsed Minor section. A project is major only if it is a big-picture project: a system or dashboard being built, a team or role change, a budget or plan decision, an account or tool problem. One post, one client task or one photo request is minor.
- The row shows only the name, status, who it waits on, the due date and the `Next step` detail, so write those as 2 to 6 words. The summary, owner, other details, tasks and updates show only after a click.
- Status colours: green for active and in progress; amber for waiting, at risk; red for blocked, stuck and overdue (a project past its due date shows a red overdue pill); grey for everything else (not started, parked).
- Filter by priority (High, Medium, Low; needs the deployed `projects-hub-read` that returns `priority`). There is no This week page and no Sign out button (removed 26 Nov 2026).
- The migration is additive. The read function works before and after it is applied (new fields just come back empty), so there is no required order.

## Progress view (29 Nov 2026)

The Projects page now opens with four boxes (open, overdue, quiet for a week, finished in 30 days), a "Waiting on" row of people with counts, a "Latest news" card of the newest updates across projects, and a collapsed Finished section so done projects can be found again.
