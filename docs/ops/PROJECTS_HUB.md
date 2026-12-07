# Projects Hub

The Projects section of the Hub, an admin-only page of its own at `syncview.synchrosocial.com/hub` (not in the Kasper tab; files in `hub/`, shared with the Ads section, see [ADS_HUB.md](ADS_HUB.md)) that shows the owner's ongoing projects and what is happening on each. The page is a tree (7 Dec 2026, see "Tree page" below): projects, then sub-projects, then side things, then details, top to bottom by priority. The page is written once and draws whatever rows exist, so a new project or a new labelled field needs no code change.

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

## Tree page (7 Dec 2026, migration `20261207030000_projects_hub_tree.sql`)

This replaces the Big picture list, the four boxes, the filters, the Waiting on row, Latest news and the Minor section. The page shows no status, overdue, waiting, importance, priority or date label. Those columns stay in the tables and the agent may keep filling them; the page ignores them.

- **Shape:** one self-linking table. `parent_id` (new, null = top level) points at the project a row sits under, to any depth. Depth is what makes a row a project, sub-project, side thing or detail; there is no level column. `notes` (new, free text) is shown when a node is opened.
- **Priority is order:** among siblings the page sorts by `sort_order`, lowest first, so 10 is above 20. Leave gaps (10, 20, 30) so one row can be slotted in without renumbering. Equal numbers fall back to the name.
- **Opening a node:** the arrow shows what sits under it; the name opens its details: `summary`, the `Next step` detail, `notes`, `link` (https only), any other `details` keys, its open tasks and its latest three updates. Dates and statuses are not shown there either.
- **Finished:** a row whose `status` is done, completed, complete, closed or shipped, or whose `done_at` is set, leaves the tree and goes to a collapsed Finished list at the bottom. Open children of a finished row stay in the tree as top level rows.
- **Never breaks:** a row whose parent is missing, archived or finished is shown at the top level; a loop of parents is cut at the first row met. Archive a row (`archived = true`) to hide it.
- **Writing it:** `insert ... (name, parent_id, sort_order, summary, notes, details, link)`; set `source_id` as before so the sync can match rows. Moving a row is one update of `parent_id` and `sort_order`.
- Rows that exist today have no parent, so the page starts as a flat list in `sort_order` until the agent files them under each other.
