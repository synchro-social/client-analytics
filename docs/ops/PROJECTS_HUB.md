# Projects Hub

The Projects section of the Hub, an admin-only page of its own at `syncview.synchrosocial.com/hub` (not in the Kasper tab; files in `hub/`, shared with the Ads section, see [ADS_HUB.md](ADS_HUB.md)) that shows the owner's ongoing projects and what is happening on each. The page is written once and draws whatever rows exist, so a new project, a new status word or a new labelled field needs no code change.

## Tables (migration `20261124170000_projects_hub.sql`)

Locked to `service_role`; no browser role can read or write them. RLS is on.

| Table | One row is | Columns the page uses |
| --- | --- | --- |
| `projects_hub_projects` | a project | `name`, `status` (free text), `owner`, `summary`, `details` (free-form object), `sort_order`, `archived` |
| `projects_hub_updates` | something that happened on a project | `project_id`, `body`, `kind`, `details`, `created_at` |
| `projects_hub_tasks` | a task, optionally on a project | `title`, `status` (free text), `owner`, `due_date`, `project_id`, `details`, `done_at` |

- Every key in a row's `details` object is shown as a labelled line. An `https://` value becomes a link; anything else is plain text.
- `status` words `active`, `on track`, `in progress`, `live`, `running` show green; `blocked`, `at risk`, `waiting`, `stuck` show red; every other word is grey. Any word works, and it also becomes a filter chip.
- A task is finished when its status is `done`, `completed`, `complete`, `closed` or `shipped`, or when `done_at` is set. Set `done_at` when finishing a task so it shows under Done this week.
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
