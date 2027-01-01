# SyncMate's model list: eight new MAGI models, edit and extend models sorted under the right kind

- **Why:** the daily check found eight models Higgsfield added that the saved list did not have. Three older and one new "edit" or "extend" models were listed as text-to-image.
- The list is regenerated from Higgsfield's docs (109 models). The kind of a model is now read correctly for `/edit`, `/extend` and `video-extension`.
- **Known and left:** one "finalize draft" video model is still listed as text-to-image; there is no kind that fits it.
- Guards: `node scripts/higgsfield-catalog.js --check`. Undo: revert the merge.
