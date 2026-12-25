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

**Tests.** `test/samples-client-never-lost-browser.js` (new) and the `monthCount` and `heading` parts of
`test/client-phone-review-bar-browser.js`: each failed on main first, apart from the guards marked as such.

**Review.** One independent read found four faults in the first version (a change already made asked again, a request on a newer
video, two tabs, a later round). Each is fixed and has its case in the test.

**Undo.** Revert the merge. Entries left in a browser (`sv-client-sample-answers-v1`) are then ignored.
