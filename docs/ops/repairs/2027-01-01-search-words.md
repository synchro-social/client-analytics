# Search found nothing for a name plus a client (1 Jan 2027)

In SyncLinear search, "video 3" plus a client name gave "No results": the whole text had to be inside the title. Now, after
the closer matches, an issue is also found when every word begins a word of its name, its client or its number
(`_prodSearchRank`, `220-production-attribution-views.js.part`, mirrored in the design file). Guard: section 14 of
`test/synclinear-big-check-browser.js`.
