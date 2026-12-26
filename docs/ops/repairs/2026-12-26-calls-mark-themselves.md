# Sales calls mark themselves as showed

- **Why:** ten past calls waited under "Did they show up?" and nobody knew the answers (the owner asked for SyncView to do it by itself, 26 Dec 2026). Nine of the ten had happened; the proof was in Fathom all along.
- `robot-crm-calls` runs every 15 minutes on Supabase's timer. A Fathom recording in which the lead talks marks the call Showed, with a link to it as a note. A call moved or cancelled in iClosed gets its new time or is cleared (n8n tells Leads about moves for some calendars only).
- It never marks a no-show, because that button also starts the No-show automation and a missing recording proves nothing. It sends nothing to anyone. If a person puts a mark back, the same recording does not mark it again.
- Today asks from 90 minutes after the start of a call, not during it.
- Checked before shipping against thirteen real past calls without writing: the same answers as a check by hand.
- **After the merge:** apply `20261226050000_crm_call_check.sql`, then save the Fathom key with `crm_call_check_key_set` as the server role. Until both are done nothing changes, except that Today asks 90 minutes after the start.
- **Known and left:** a call moved by hand in Google Calendar is only noticed once its recording exists; calls not recorded in Fathom still need a person.
- Guards: `test/crm-call-marks.js`. Undo: `select cron.unschedule('robot-crm-calls');`, and revert the merge for the 90 minutes.
