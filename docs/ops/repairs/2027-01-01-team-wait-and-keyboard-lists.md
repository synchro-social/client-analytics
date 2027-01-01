# Team page waits with grey bars, and the Client Credentials lists work from the keyboard

- The client onboarding form on a computer: the focus or red ring round a field is no longer cut off on both sides (`test/onboarding-field-ring-browser.js`).
- **Why:** the owner's non-stop testing ask; the word "Loading" is not allowed, and the lists could not be chosen from without a mouse.
- /team shows grey bars while the key is checked.
- The client and platform lists in Client Credentials: Enter opens them on the chosen line, arrows walk them, Enter picks.
- Guards: `test/team-page-browser.js`, `test/credentials-notes-hidden-browser.js`. Undo: revert the merge.

Leads: someone whose first call was cancelled (no time left) still read "Call 1 booked" in the list, the panel and search. They read "Call cancelled" now, and the panel suggests "Offer a new time" when no next step is set. Display only: the saved stage is unchanged.

Hub, Ads, found on New Year's Day: on the first day of a week or month "so far" read "Jan 1 to 1" and could compare an empty day with a full one (no arrows now, "for 1 day"); a month in a chart read "Dec 26", which looks like 26 December (now "Dec ’26").

Leads: someone opened from the keyboard lost the keyboard when their history arrived (the panel is drawn again), so Tab walked the page behind it. The focus stays on the panel now.

Hiring: picking an application, a role or a filter from the keyboard drew the buttons again and lost the keyboard. It stays on the one pressed now.

2027-01-01: Leads, the Due heading menu opened past the right edge of a narrow screen. It now opens leftwards from its heading. Test in crm-leads-browser.

2027-01-01: Hub, Ads, "This month so far" on 30 or 31 March compared with a stretch that ran into March itself (February is shorter). The earlier period now stops at the end of February. Test in ads-hub-page-browser.

2027-01-01: Leads, the numbers in a heading menu counted everyone, also with Cold or Warm or another heading chosen, so a choice could read 3 and give 1 row. They count what picking it gives now (a choice may read 0). Test in crm-leads-browser.

2027-01-01: Hub, Ads, sorting by "Lowest cost per result" dropped every ad with no result yet, without saying so. They stay now, after the ones with a cost. Test in ads-hub-page-browser.

2027-01-01: the search on Onboarding and the "which won lead" pick list on Clients did not find a name with an accent when typed without it. Both ignore accents now. Tests in staff-onboarding-page-browser and crm-leads-browser.

2027-01-01: every search box and client pick list (Submit, the client picker, Calendar, Workload, weekly reports, Filming plans, SyncLinear, Messages, Kasper credentials and client profiles) finds an accented name typed without the accents. One shared fold, _svFold in 070. Test: test/search-accents.js.
