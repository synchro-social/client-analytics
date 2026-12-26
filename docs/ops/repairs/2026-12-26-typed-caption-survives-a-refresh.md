# A caption being typed was lost when the page was refreshed after another card saved (26 Dec 2026)

**Status:** fixed on the branch, tested offline. Not seen on the live site yet.

**What a person saw.** They change something on one card, start a caption on the next, and refresh or close the tab
before that caption is sent. Normally it comes back with "Caption not saved yet, Discard / Save". Here it came back
for a moment looking saved, then turned into the old caption, and the new words were gone.

**Why.** The first card's save stores the whole calendar in the browser for the next visit, including the words still
being typed on the other card. On the next visit that stored copy is painted before the network answers. The card
compared the kept draft with the stored copy, found the same words, took them as saved and deleted the draft
(`_calTextDraftView`). Then the server's answer brought the old caption.

**Fix.** A draft is only dropped for being "already saved" when the cards come from the server (`!calState.fromCache`).
It covers every text the Sheet keeps: caption, second caption, title and call to action.

**Test.** `lost-work-drafts-browser.js`, "Another card saves meanwhile": fails without the fix, 3 of 3.
Found by random typing, status presses and refreshes on a copy with made-up cards.
