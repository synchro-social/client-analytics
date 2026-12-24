# A SyncLinear change made without internet shows at once after a refresh again

- **Why:** the bad moments walk (`bad-moments-browser.js`, "SyncLinear, no internet, then refresh") was red now and then on GitHub.
  Two changes that do not touch SyncLinear met it on 24 Dec 2026.
- **What was wrong:** the change was never lost, but the next page hid it for about 25 seconds and showed the old value without a word.
  A page that goes away leaves its unsaved changes with the time 0, "free to take". Its own retry could still fail a few
  milliseconds later, and that wrote the current time over the 0, "this page is open and saves them itself". The next page then waited
  until that time was 25 seconds old. The walk leaves 1.5 seconds after the press, exactly when the first retry runs.
- **Proof:** the walk's three cases, 270 times on GitHub's computers with every write to the browser's storage logged: 62 failed. All 62
  had that late write, and none of the 208 that passed did. With the fix, the same 270 times: none failed. By hand: saved 25.5 s after the refresh before, 2.1 s now.
- **What changed:** a page that has gone away writes nothing more (`_prodSavesLeft` in `src/index/235`). The next page asks again
  with the same request id, so nothing is saved twice. A refusal that arrives after the goodbye is now said on the next page; before, it
  was dropped without a word. A page the browser brings back with the Back button starts writing again.
- "Asset access could not be verified" in the red runs has nothing to do with it: the stand-in server always gives that.
- **Known and left:** a tab that is killed without a goodbye still keeps its changes for up to 25 seconds before another page takes them.
  Trial answers (`src/index/194`) can write late in the same way; there the next page does show the answer and sends it up to 30
  seconds later.
- Guards: three cases in `test/prod-save-line.js`, part 3 (red without the fix), and the walk, which was not changed. Undo: revert the merge.
