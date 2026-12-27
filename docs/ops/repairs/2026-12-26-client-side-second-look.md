# The client's side, a second look: two pages open, and a short window

- **Why:** the owner, 26 Dec 2026: test everything. A second pass over the client's pages, used as a busy client would. Three faults.
- **Onboarding form open in two pages.** Closing the older page saved its older answers over the newer ones on the device, so what
  was typed last was gone when the form was opened again. Cause: every closing page saved, also one nobody had typed in. Now only a
  page with unsaved typing saves on closing, a page without any takes over what is written in the other one, and when the form is
  sent from one page the other one says so too.
- **The same part changed from two pages of one link.** The second request was refused with "A change request from another tab was
  saved first", never sent, and gone after a refresh. The first request is with the team by then, so the second set of words now
  goes as one more note on it, through the client's own waiting line (185).
- **The video covered the buttons.** With a change box open, a long post name and a window about 600 to 650 px tall (a laptop with the
  page zoomed), the video kept at least 160 px and lay over the parts above it and the change box below it. It is now as tall as its
  room, at least 60 px.
- **Known and left:** after a refused Submit on the onboarding form, a field filled in since stays red until Submit is pressed again.
- Guards: `test/client-second-look-browser.js` (`form`, `change`, `short`; every part fails on the code before).
- Undo: revert the merge. No data, switch or function changed.
