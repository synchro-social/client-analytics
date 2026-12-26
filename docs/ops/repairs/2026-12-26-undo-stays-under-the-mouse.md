# Undo of a moved post stays under the mouse

26 Dec 2026, found while testing the calendar on the real site.

After a post is moved to another day, the message with Undo is replaced about a second later by a longer one that also
offers to move the due date. The buttons sit elsewhere in it, so a press meant for Undo missed, or could land on
"Make it Wed 30 Dec".

Now the message waits while the mouse is on it, and the due date is said once the mouse leaves or the message goes.
Fix in `src/index/199-dates-follow.js.part`, test in `test/dates-follow-browser.js` ("on the way to Undo").
