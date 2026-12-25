# A page opened before a release still finds its scripts after it

- **Why:** the look at the real site went red on the publish of PR 256 (24 Dec 2026, 17:48 UTC). A client link got an old page whose
  script `sv-09-core` answered 404, on both looks. A few minutes later all pages opened.
- **What was wrong:** a page asks for script files by their exact names, and Cloudflare serves only what the newest upload holds. The
  old hosts carried older files along (OPEN_REPAIRS 310 and 720); that step did not come with the move to Cloudflare on 9 Dec. So after
  every release (1) servers that still handed out the old page had already lost its files, and (2) a tab opened earlier could not load
  a part it had not needed yet.
- **How long:** in the red run the old page was still served 20 to 28 seconds after the publish. On a throwaway project (deleted the same hour), asked 6 times a
  second from one place, old and new pages were mixed for 23 and 29 seconds after two releases and not at all after a third. For (2)
  there was no end: the file stays gone.
- **What changed:** `scripts/pages-keep-files.js`, called by `scripts/cloudflare-site-deploy.js` before the upload, puts back the script
  files of every release that was live in the last 48 hours, read from the release's own permanent address and checked against the hash
  in the name. A style file named the same way (`js/sv-style-<hash>.css`) is kept too, ready for when the page has one. The 9 MB `sv-full` is kept only for the release being replaced and those of the last hour. Previews are not touched, and
  neither the workflow nor the look at the real site changed.
- **Tried on the real releases** (reading only): 172 files, 88 MB, from 48 releases, in 16 seconds.
- **If it cannot read the live release**, the publish stops before anything is uploaded and the site stays as it was: run it again. An
  older release it cannot read is a WARN line in the log.
- **Known and left:** in the first half second after a release a new page can ask a server that does not have the new files yet (4 of
  about 200 on the throwaway project). The page's own single reload covers that. After an undo, tabs open on the undone release miss
  their later parts until the next publish, which brings them back.
- Guards: `test/pages-keep-files.js` runs the whole deploy script against a stand-in Cloudflare (red without the fix). Undo: revert the merge.
