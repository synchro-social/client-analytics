# Ads, Report and Automations in the CRM say only what we know

- **Why:** the owner saw `{{ad.name}}` as an ad's name on the Ads tab and asked for a walk through the whole CRM.
- **Ads:** Facebook's placeholder shows as "Ad name missing" and never replaces a real name. "Call done" now needs someone to have marked the call; a passed call nobody marked says "Not marked yet", and a no-show, a held call or a signature marked in Leads shows here too. Two people from the Instagram profile link are no longer listed as ad leads. Calls from the old records show their own day (they were a day early, with an invented hour). One spelling per calendar. Someone who booked twice shows the newest booking. The form answers are easier to read.
- **Report:** test people are no longer counted or offered for merging, and every source has a name in words.
- **Automations:** says on which day the wording was copied from n8n.
- **All three, and Today:** "Try again" after a failed first read did nothing on Report, Automations and Today (the button named a function the page could not see). An old copy on screen now says it is old. On a phone, Ads and Report were wider than the screen.
- **Known and left:** the n8n wording itself is a copy from 27 and 28 Oct 2026 and misses the emails added in December. The placeholder comes from six paused August ads whose tags sit in the Website URL field.
- Guards: `test/ads-leads.js`, `test/crm-leads.js`, `docs/syncview-design/tests/crm-tabs-browser.js` (in the browser guards). Undo: revert the merge.

**26 Dec 2026, second round (three ideas the owner said yes to):**

- **Ads:** results per ad on top (leads, booked, showed up, signed).
- **Report:** This month, Last 3 months, All time, by the day people came in. People with no known day are only in All time, and the page says so.
- **Automations:** the wording was read again from n8n (read only) and now has the December emails; the rows are in the database, not here. The page asks n8n when each automation last changed and marks the ones changed after the copy (`crm-leads` action `n8n_changes`, secret `N8N_API_KEY`). Not proven until deployed: that this key may read workflows. If it may not, the page says it could not check.
- Guards: `test/crm-report.js`, `docs/syncview-design/tests/crm-tabs-browser.js`. No migration. Undo: revert the merge; the database rows can stay.
