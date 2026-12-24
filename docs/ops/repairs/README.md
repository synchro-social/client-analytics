# Logbook notes, one file each

Since 23 Dec 2026 every note about a change is its own small file in this folder. Before that, all of them were added to the end of
one file, [`OPEN_REPAIRS.md`](../OPEN_REPAIRS.md), so any two changes made at the same time clashed.

## Write one

Make a file named with today's date and a few words: `2026-12-24-month-waiting-posts.md`. Small letters, digits and hyphens only.

```markdown
# What changed, in one line

- **Why:** what was wrong or asked for, and by whom ("the owner").
- What changed, in plain words.
- **Known and left:** what this does not fix.
- Guards: the tests that hold it. Undo: usually "revert the merge".
```

- One file per subject, normally one per pull request. No number: refer to a note by its file name, `repairs/2026-12-24-month-waiting-posts`.
- More to say about it later? Add a dated line at the end of the same file. What it said before stays.
- This repository is public: no client names, client slugs, staff full names, secrets or share links, in the file name either.
- Write one for anything that changes how the system behaves. A small leftover from a review is a GitHub issue instead.

## Find one

`node scripts/repair-notes.js` lists the newest. `node scripts/repair-notes.js caption tiktok` finds every note, new or old, that has
both words. There is no list to keep up by hand, because a list in one file would clash again.

Notes 1 to 933 stay in `OPEN_REPAIRS.md` with their numbers, so "OPEN_REPAIRS 733" still means the same note. That file is closed:
`scripts/safety-checks.js` refuses a new entry in it, and a file here with a wrong name or no title.
