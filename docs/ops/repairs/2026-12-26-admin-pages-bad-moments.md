# Admin pages: one agreement per send, and typed work stays

- **Why:** a walk through the admin pages on a private copy, asked for by the owner on 25 Dec 2026. Each fault below was seen in a browser before it was fixed.
- **Sales Intake could send two contracts.** While "Creating agreement" was running, leaving the page and coming back drew a fresh form with the send button on. A second press was a second real agreement. The page now remembers that one is on its way.
- **Sales Intake said "Try again" after a lost answer,** although the agreement may have gone out. It now says so, and to look for the Slack confirmation first. A plain refusal (HTTP 4xx) still says try again.
- **Sales Intake lost the whole form** when the page was left within half a second of typing: the late save read a form that was gone and kept nothing. It now saves what was typed at that moment.
- **Time Off (admin) emptied everything on every approval:** a note on another request, and half-filled Log time off, Add adjustment and Member setup. They are put back; only the form just sent starts empty.
- **Client Credentials dropped its list when a refresh failed,** also right after a save that worked. The list stays, with a line and Try again. Closing Add or Edit with something typed asks first.
- **Clients, New client and the checklist** said "Nothing was changed" when the line dropped, which nobody can know. They now say to check.
- **Known and left:** a browser refresh (not just another tab) while an agreement is being sent still forgets that it is on its way.
- Guards: `test/admin-pages-bad-moments-browser.js`. Undo: revert the merge.
