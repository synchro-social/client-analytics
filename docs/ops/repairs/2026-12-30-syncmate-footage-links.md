# Footage links: one card per name, and an unlink

2026-12-30. `vault_link_videos` with a name like "Video 2" linked every card of that name, in every batch, and nothing
could unlink. Footage is deleted 30 days after every linked card is posted, so a wrong link moves that date.

- The connector now turns each name into one card id before the vault links it. A name that fits several cards links
  nothing and returns their ids.
- New action `vault_unlink_videos` (card ids only), written to the change log first, undone with `restore: true`.
- The client-vault function itself still matches by name: a direct call to it, outside SyncMate, behaves as before.
- To undo this change, revert the pull request.
