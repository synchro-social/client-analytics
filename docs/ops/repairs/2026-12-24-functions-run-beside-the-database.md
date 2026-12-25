# Server functions run beside the database, and the page's styling is kept by the browser

- **Why:** the owner asked for a round on speed. The usage log of 21 to 24 Dec: the first opening of SyncLinear took 3.9 s in the middle
  and 6.3 s for the slowest quarter; for the Calendar Sheet it was 1.6 and 3.3 s, with a tail far above that.
- **Cause 1, distance.** Supabase runs a function in the region nearest the caller. The database is in Ohio (`us-east-1`), and the
  colleagues in Argentina (10 addresses, 19,637 calls in 15 hours) got functions in Sao Paulo, so every question a function asked the
  database crossed the continent. Middle times in Sao Paulo and in `us-east-1`, 24 Dec: sign-in check 610 and 243 ms, saving a card 939
  and 378, saving a work item 1,336 and 526, reading comments 1,619 and 722, the video player 1,525 and 640.
- **Change 1:** the head's `fetch` (005) adds `forceFunctionRegion=us-east-1` to every call to our functions. The board of Workload has
  done this since December: from Argentina the longer way costs about 120 ms once, instead of 150 ms per database question. After a 502,
  503, 504 or no answer the tab names no region for five minutes, because Supabase does not reroute a call that names one. Test robots
  are left alone (`navigator.webdriver`), because 134 test files answer these addresses by their exact spelling. Uploads that go through
  `XMLHttpRequest` (TikTok, Instagram) are not covered: there the time is the file, not the distance.
- **Cause 2, the page itself.** Cloudflare gives HTML no version mark, so every opening downloaded all 338 KB (compressed) again, 285 of
  them the one `<style>` block.
- **Change 2:** the site build (`splitStyle` in `scripts/pages-site.js`) moves that block to `js/sv-style-<hash>.css`. A later opening, in
  the middle of 5: 85 ms sooner at 50 Mbps, 270 ms at 10, 650 ms at 3. A first visit after a release that changed the styling is as
  before. The repository's `index.html` is unchanged. An older page needs its own style file after a release: `scripts/pages-keep-files.js`
  keeps it.
- **Cause 3, slow computers.** A card's SyncLinear task was drawn from the saved copy, but the page built the whole list a second time
  before the browser could show it.
- **Change 3:** a sub-issue that is drawn with its parent is not built again; the live list brings the finished rows, as it always did.
  The saved copy is written 0.4 s after the live list is drawn, not before. On a computer four times slower than the test machine and
  0.15 s of extra distance, three openings: the task shows at 2.8, 2.6 and 2.3 s before, 2.4, 2.4 and 2.2 s after; the longest freeze
  831, 909 and 792 ms before, 675, 850 and 662 ms after.
- **Known and left:** the freeze when the live list replaces the saved one (about 0.7 s on such a computer, 0.2 s on an ordinary one).
- **Guards:** `test/function-region.js`, `test/open-item-speed.js`, `test/pages-site-allowlist.js`,
  `docs/syncview-design/tests/pages-site-browser.js`.
- **Undo:** revert the merge.
