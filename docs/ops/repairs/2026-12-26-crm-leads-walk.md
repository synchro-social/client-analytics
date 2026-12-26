# Leads, Today and the lead paths: what a full walk found

- **Why:** the owner asked on 26 Dec 2026 for a walk through the CRM. Each fault below was seen on a private copy with made-up people, or read in the live data (look only), before it was fixed.
- **Marking calls on Today.** A second call pressed while the first was saving was ignored; it now saves too. A list read just before a save could bring a marked call back; that answer is now dropped and asked again.
- **"Showed" lived in two places.** Showed on a person left them on Today, and Today's buttons left the Showed column empty. Both now mark the call and move the stage, and changing a wrong answer moves it too (only No-show on Today adds them to the No-show automation, as before), and the Showed column reads the stage when nothing else was marked. No stored data was changed.
- **Slow or lost connection.** Saving an edit before the person had been read could clear the reason it did not close. It is left alone now. A person that could not be read has Try again, and Today says when it shows an older list.
- **Evenings in the Americas.** Follow-ups due tomorrow showed as due today once it was tomorrow in UTC. The page now uses its own day.
- **Search by email or phone** never found anyone, because the list does not carry them. A typed address or number now asks the function (`find`, same access as the list, at most 20 people).
- **The timeline** showed raw words ("call outcome"), called ad forms "Imported from a list", and put late reports on the day we were told. Every kind now reads as a sentence, on the day it happened. Dates in another year say the year.
- **A cancelled call** still suggested "Have the call"; it now says "Offer a new time".
- **Phone.** The menu on /leads was squeezed and scrolled out of sight after every tap. On the lead paths, the chosen person's line was hidden behind their story.
- **Looks.** No pill shapes left on these pages, and the buttons on a person's own page can be seen. Rows no longer pretend they can be dragged: there has been nothing to drop them on since the stages became one list.
- **Known and left:** people whose call was cancelled keep the stage "Call 1 booked" and are on no to-do list. That is an idea waiting for the owner.
- Guards: `runWalk` in `docs/syncview-design/tests/crm-leads-browser.js`, the phone check in `crm-hub-browser.js`, `test/crm-leads.js`. Undo: revert the merge. The page works with the older function too; only search by email or phone waits for the new one.
