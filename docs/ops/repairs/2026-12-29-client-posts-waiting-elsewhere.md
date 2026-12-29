# The client's Calendar says when posts wait for them in another month

- **Why:** the Calendar opens on the current month. A client whose waiting posts were all in the next month saw an empty month and could think there was nothing to do (phone bug hunt, 28 Dec; the owner chose to keep the current month and point the way, 29 Dec).
- **Changed:** on a client link, Month, Week and the phone Calendar (List and Month) show one line such as "3 posts are waiting for you in January"; a press goes to the first of them. "more" when some also wait in what is shown; two months are both named; three or more say "in other months" (`_calWaitingElsewhere`, 180; phone 470). Posts with no day, samples and Trial only cards are not counted, as they already stand on their own. The Sheet shows all months and the team's pages are unchanged.
- **Left:** nothing.
- **Tests:** `test/month-client-review-browser.js`.
- **Undo:** revert the merge. No migration, function or switch.
