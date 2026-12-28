# A client's answer on a sample is kept until it is saved (25 Dec 2026)

**Why.** The owner asked for a pass over everything a client sees through their link: fast, never loses an answer, polished.
On a post this was already so (185). On a sample it was not.

**What a client could run into**

- An Approve, a change or a comment on a sample was gone when the page was refreshed right after it, or when the line was
  down. It was refused with a window full of codes and never sent again.
- Two quick answers on one sample with a bad line: the second save took the first one's failed mark off, so the first looked saved.
- After a comment on a sample, Approve stayed grey on a computer until something else redrew the card.
- A change asked while another save of the same sample was running could reach the status without its words.
- Month: "N posts this month" kept the first month's number after going to another month.
- Review page: after asking for a change the heading still named that part as waiting.
- Notes of a sample whose part has no work item told the client about "an exact Production deliverable". Plain words now.

**What changed.** New `292-core-client-sample-answers`: one entry per answer in the client's own browser, from before it is
sent until the server has it or the client was told. It goes again when the line is back, when the tab is looked at, after a
while, and on the next visit. The sample is read from the server first: an approval never lands on a newer video or a
later round, a change request that comes too late goes on the part as a note without moving its status, and words keep their
id, so they are never there twice. An answer another tab sent is let go here. The team's own saves are unchanged. No server change, no switch.

**Calmer Sheet cards (added 26 Dec, the owner's yes the same day on a picture).** On a client's Sheet one button names the
parts that wait ("Review video, visual and caption") and opens that post's review page over the Sheet, the window Month and
Week open, in place of a "Needs your OK" label for each part. Clients read "Visual" everywhere and dates as "Mon 28 Dec"; an
empty Call to action is not drawn (about 6 in 100 posts have one), and the loading shape follows. The team's cards are as they were.

**Tests.** `test/client-sheet-calm-browser.js` (new), `test/samples-client-never-lost-browser.js` (new) and the `monthCount` and `heading` parts of
`test/client-phone-review-bar-browser.js`: each failed on main first, apart from the guards marked as such.

**Review.** One independent read found four faults in the first version (a change already made asked again, a request on a newer
video, two tabs, a later round). Each is fixed and has its case in the test.

**Undo.** Revert the merge. Entries left in a browser (`sv-client-sample-answers-v1`) are then ignored.

2026-12-26: the automatic reviewer on the pull request found one more: after a refused answer, the next approval of that part no
longer knew its review round, so it could land on a later one. Fixed, with its case in `refused`.

**28 Dec 2026, typing while another answer waits.** When an answer met a dropped line the samples review was drawn again, and
the box a client was typing in on another sample lost its focus: the letters after it went nowhere. Seen as the `offline` case of
`test/samples-client-never-lost-browser.js` going red now and then: words put in at that moment never arrived, so "Request change"
stayed grey. The redraw now gives the box its focus and caret back and keeps the scroll (`_sxrRenderBodyNow`, 280), as the
Calendar does. Guard: the `typing` case of the same test, which failed every time before.

**28 Dec 2026, who met it.** The note above on typing speaks of clients, but no client had been able to reach this page since 26 Dec 2026
(`old_page_closed`): old links open the calendar. Only the team, opening the page by its address, could meet the fault.
