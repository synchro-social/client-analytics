# Hiring: opening another application while a save is on its way no longer blanks it

- **Why:** a desktop test found it. Press a button on one applicant, open another before the answer: the save then read the
  first application again, which cut off the read of the second. The right side fell back to "Select an application".
- The first is now read again only while it is still the one open, and what became of the save is said in a small notice
  with the person's name, not under somebody else's.
- Guards: `test/hiring-switch-while-saving-browser.js`. Undo: revert the merge.
