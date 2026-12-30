# The monthly check-in email takes its list from the database

- **Why:** the owner wants the team off Google Sheets, and a client who had been archived was still on the Sheet's list.
- New private table `monthly_checkin_list` (off by default) and view `monthly_checkin_send_v1`. The n8n workflow "Clients, Monthly Check-in" reads the view. Archived, inactive and test clients drop out by themselves, and the address is the one in `client_profiles`.
- The email greeted people by the first word of their name, so a client with a title was greeted by the title. `greet_as` holds the name to use.
- `cc_emails` with `cc_on` copies other people in, per client: `20261230160000_monthly_checkin_cc.sql` adds `cc_list` to the view and the email step reads it.
- `slack_reminder_on` with `slack_channel_id` posts the same note in the client's Slack channel at the same time, as SyncView Bot: `20261230170000_monthly_checkin_slack.sql` adds the channel and the person to tag to the view. The channel is off for every client unless switched on.
- The January 2027 send moved from the 1st to Monday the 4th, on the owner's yes.
- **Known and left:** the first real send from the new list is 4 January 2027. If the email step fails, the run stops before the Slack step and the error workflow says so. There is no screen for the list yet.
- Guards: `test/monthly-checkin-list-migration.js`. Undo: restore the earlier n8n version first (`docs/ops/N8N_EDIT_LOG.md`), then the ROLLBACK file.
