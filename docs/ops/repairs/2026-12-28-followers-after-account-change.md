# Weekly follower line compared two different accounts

**Why.** The Monday client message takes this Monday's follower count minus last Monday's, without
knowing which account each was read from. Accounts corrected on 22 December produced false changes
in the 28 December messages.

**What changed.** `analytics-weekly-posts` reads `client_profile_edits` (every account change is
logged there). A platform whose handle or channel id changed after last Monday's reading gets no
follower number that week. `@` and capital letters in a handle are not a change. If the log cannot
be read, the whole followers line is left out. No database change.

**What is left.** A change made by hand in SQL is not in that log, so it is not seen. The CRM's
follower chart draws the stored numbers as they are, so it can show a step where an account changed.

**Tests.** `node test/analytics-weekly-posts-function.js`. **Undo.** Revert the merge.
