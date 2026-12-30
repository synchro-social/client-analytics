# A client's graphic kit is found however the name is typed

2026-12-30. `graphic_kit` answered "no kit yet" when the client was typed without the hyphen the kit is saved under.
A save made that way would also have started a second kit beside the real one.

- `graphic_kit*` and `pizarra_*` now match the name or slug, ignoring case, spaces and hyphens (`clientslug.mjs`).
  An exact saved spelling still wins, and two saved spellings are listed rather than guessed.
- `tool_list` filters by client the same way.
- Also in this change: two unlinks on one footage folder can no longer overwrite each other, and the unlink reads
  every page of a client's cards.
- To undo this change, revert the pull request.
