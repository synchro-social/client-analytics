# How the team uses SyncView (staff usage log)

Asked for by the owner on 21 Dec 2026, to see which pages and tabs nobody uses and to spot slowness before someone complains.

**What is recorded**, one row each in `public.staff_usage_events`:

| `kind` | When | Fields |
| --- | --- | --- |
| `open` | A signed-in staff member opens a page or a tab | `page`, `tab`, `load_ms`, `first_load` |
| `decision` | A part waiting at For SMM Approval is approved or sent back | `page`, `tab`, `decision` (`approve`, `changes`), `part` |

Every row has the time, the person (the name they signed in as; the server checks that their role key fits it) and `device` (`phone`, `computer`).

- SyncLinear (`production`) rows read `list` or `task` (one task open) from 1 Jan 2027; older rows have no tab.
- Calendar tabs: `organizer` is the Sheet, `smmreview` is the SMM's Review tab (removed 22 Dec 2026, OPEN_REPAIRS 884, so no new rows), then `month`, `week` and `trials`. Kasper's page records its sections; the side boards read `alfred board`, `rocio board` (the graphics board) and `video review board`.
- `load_ms` runs from the click (or, for `first_load`, from opening the address) until no loading skeleton is on screen. It is empty when the person left first, when it took over a minute, or when the time would not be fair (the browser tab was hidden, or the person was still signing in). A long run of empty times on one page is worth a look too. Times come in steps of about 100 ms, and a page that shows words instead of a skeleton while it loads reads as loaded too early.
- One row per part: a pick that moves three parts at once is three rows. A decision row means the button was pressed, not that the save landed; `deliverable_events` is the record of what was saved.

**What is not recorded:** clients on their links, test robots, client names, cards, typed words, single clicks, trial version cards' own status picks, approvals made on the Samples page or the Production board (and the Samples page's own tabs), the separate `/hub` and `/team` pages, and the inner views of Leads.

**Where it lives:** page `src/index/042-core-usage-log.js.part`; function `supabase/functions/staff-usage`; table and 180 day clean-up `supabase/migrations/20261221233000_staff_usage.sql`. The table has no browser access. Tests: `test/staff-usage.js`, `test/staff-usage-browser.js`.

**To stop it:** revert the pull request; nothing depends on it.

## Reading it

```sql
-- Who uses which tab, last 7 days
select member_name, page, tab, count(*) as opens, count(distinct at::date) as days
from staff_usage_events where kind = 'open' and at > now() - interval '7 days'
group by 1, 2, 3 order by 1, opens desc;

-- Review tab or Sheet: where SMM approvals and change requests come from
select member_name, tab, decision, count(*) from staff_usage_events
where kind = 'decision' group by 1, 2, 3 order by 1;

-- Slowest pages per person (half of opens are faster than `usual`, 9 in 10 faster than `slow`)
select member_name, page, tab, first_load, count(load_ms) as timed, count(*) as opens,
  percentile_cont(0.5) within group (order by load_ms) as usual,
  percentile_cont(0.9) within group (order by load_ms) as slow
from staff_usage_events where kind = 'open' and at > now() - interval '7 days'
group by 1, 2, 3, 4 having count(load_ms) >= 5 order by slow desc;
```
