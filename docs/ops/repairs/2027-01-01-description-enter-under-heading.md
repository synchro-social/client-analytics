# Description editor: words jumped back into the heading after Enter

Why: in a task description, pressing Enter at the end of a heading made a new line that was hidden at once (a blank line
beside a heading is drawn collapsed), so the next letters went back into the heading. Pressing Enter before a heading's
first letter turned the heading into plain text.

Changes (`240-production-description.js.part`): the line holding the caret is never collapsed; Enter at the start of a
heading opens a line above it and the words stay a heading.

Also (`230-production-create-comments.js.part`): the red "Write a comment first." goes away as soon as words are typed.

Also: pasting over selected text, or into an emptied box, kept only the first pasted line. The selection is now
deleted the way typing does it and the caret is put inside a line before pasting.

Also (`010-styles-foundation.css.part`): a list or heading inside a comment had no line of its own, so a list of tweaks
ran together on one line.

Guards: sections 9 and 10 of `test/synclinear-big-check-browser.js`, `test/prod-comment-empty-note-clears.js`.
