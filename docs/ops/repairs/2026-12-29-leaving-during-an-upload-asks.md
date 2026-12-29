# Closing or refreshing the tab during a Post tab upload asks first

- **Why:** a post whose video was still uploading was lost without a word when the tab was closed or refreshed (found while testing for lost posts, 29 Dec 2026; the owner said yes to a warning).
- **Also found:** SyncView could do it by itself. A tab in the background reloads itself when a new version is published, unless work would be lost (350), and an upload did not count as work. Shown with the page as it was: `wouldLoseWork()` answered false during an upload.
- **Changed:** while a post is on its way, on any side of the Post tab, the browser asks before the page is closed, refreshed or left (`svPostSending`, 300). The words are the browser's own; a page cannot choose them. The tab no longer reloads itself over an upload, nor over a post that did not go and whose reason is still on the form (`svPostUnsent`). Refresh in the phone's menu says that a post is still uploading.
- Going to another page of SyncView never stopped an upload and does not ask: the post goes out from there. Now held by a test.
- **Known and left:** Safari on an iPhone or iPad does not show such a question. A crash or a lost connection cannot be asked about.
- Guards: `test/post-upload-leave-warning-browser.js`, `test/app-update-self-reload-behavior.js`. Undo: revert the merge. No migration, function or switch.
