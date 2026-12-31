# Submit: the main Notes box came back changed after a refresh

2026-12-31. The saved Notes text was put into its box without being escaped, unlike the per video notes. After a
refresh (team form and public upload link) a pasted link could change (`&section=` turned into a sign) and text
holding `</textarea>` was cut. It now goes through `_calEsc`. `test/upload-link-client-search-browser.js` holds it.
