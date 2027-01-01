# 31 Dec 2026: Templates could stay grey until a refresh

- Its rows were asked for only by the landing code, after the client list and numbers came. Opened before that, or when
  they failed, the page kept its grey shapes. The page now asks for its own rows when nobody has (050 `tplEnsure`).
- Guard: part 2 of `test/failed-read-says-so-browser.js`. Undo: revert the merge.
