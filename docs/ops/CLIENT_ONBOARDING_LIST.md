# The new client list

One list of every new client, from the day the agreement is sent until four weeks after the first post. It lives in the database
(project `uzltbbrjidmjwwfakwve`) and is read with the Supabase connector. It holds payment and contract facts, so the site, the
clients and the API keys cannot read it. Never copy names from it into this repository.

## Every check

```sql
select * from client_onboarding_missing_v1;  -- 1. must be empty: agreements, signings and client records with no row yet
select * from client_onboarding_list_v1 where status = 'open';  -- 2. most late first
```

| Column | Meaning |
|---|---|
| `step` | where the client is |
| `late`, `late_since` | every limit that has passed, and the first day it counted as late |
| `coming_up` | limits that pass soon |
| `gaps` | facts nobody recorded (for example a kickoff with no brief in Slack), and dates where Leads disagrees with ours |
| `next_step`, `next_owner`, `next_due` | who moves next. Every open client needs all three |
| `sent`, `signed`, `paid`, `emailed`, `form` | each with its source beside it (`paid_from` and so on) |

## Who hears about it

The owner hears only about what needs the owner: a payment, a contract, or a client who might leave. Day to day client work (a late video,
filming details, a client's unanswered question) belongs to the account manager: record it here, and do not bring it to the owner as
something to do (the owner, 24 December).

A kickoff brief counts wherever it was posted in Slack: the client's channel or the account managers' channel.

## What is read and what is typed

Sent, signed, paid, onboarding email, form, client record, account manager, channel and posts are **read** from the sales form, Leads,
the onboarding form, the client record and the calendar. Do not type them. Type only what has no other home, in
`client_onboarding_tracker`: `welcome_on`, `kickoff_on`, `kickoff_brief_on`, `guide_on`, `shoot_on`, `shoot_ready_on`, `first_post_due`,
the next step, the last contact, `note`, `checked_on`, `updated_by`. Deadlines written in the agreement go in `client_onboarding_dates`.

```sql
-- a new client (person_id and intake_id come from the missing view; the email alone is enough when it is the same everywhere)
insert into client_onboarding_tracker (name, email, person_id, intake_id, next_step, next_owner, next_due, updated_by) values (...);
-- the client record exists now: link it, or the same client shows up as missing
update client_onboarding_tracker set client_slug = '...', updated_by = '...', updated_at = now() where id = '...';
-- a source is wrong: correct it here WITH its source, never in Leads. The list keeps showing that Leads disagrees
update client_onboarding_tracker set paid_on = '...', paid_source = 'confirmed by ...' where id = '...';
-- the client agreed to start later: the form is late the day after this date, not three days after the email
update client_onboarding_tracker set form_due = '...', updated_by = '...', updated_at = now() where id = '...';
-- a deadline in the agreement, and later: done
insert into client_onboarding_dates (tracker_id, what, due_on, warn_days, source) values ('...', '...', '...', 7, 'signed agreement');
update client_onboarding_dates set done_on = '...' where id = '...';
-- finished, or left out on purpose: say why, never delete
update client_onboarding_tracker set status = 'finished', status_reason = '...' where id = '...';
```

**One client, one row.** The agreement, the lead and the client record are often not linked to each other. The list matches on any of
person, agreement, client record or email, so one row covers all of them. If a known client appears as missing, their row lacks that link: add it, do not add a second row.

An invoice marked paid by hand writes no payment. Leave `paid_on` empty until someone confirms the money came in.
