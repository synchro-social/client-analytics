# The rollback check has a second store for its test database

- **Why:** on 30 Dec 2026 `f27-team-rollback-proof` went red on three pull requests before it began: the store it downloads its
  test database from answered "toomanyrequests: Data limit exceeded". Nothing in those changes was wrong, and each one waited.
- The job now starts the database in a step. It asks `public.ecr.aws` first and `mirror.gcr.io` second, up to three times each.
- Both are pinned to the same digest (a fingerprint of the exact files), so the database can't change without a change here.
  To move to a newer 17: change `pin` in the job, after checking that both stores give the same digest for that version.
- **Known and left:** if both stores refuse, the job is still red, and says so. It never passes without the database.
- Guards: `test/f27-team-rollback.js`. Undo: revert the merge.
