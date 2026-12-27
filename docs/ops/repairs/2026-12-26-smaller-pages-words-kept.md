# Words typed on Submit, the TikTok form, Templates and filming plans stay

26 Dec 2026, UTC, branch, second pass of the big test on the smaller pages. All seen on the old code in a test.

- **Submit and the TikTok form, open in two tabs.** Both keep what is typed under one name in the browser, so the tab
  that typed last won: a refresh of the other tab, or a look at another page and back, put the wrong words in it. Each
  tab now also keeps its own copy (sessionStorage; `_svTabForm...` in part 131). A new tab still starts from the last
  form typed anywhere. A form that was sent is noted by its words, so a copy of it in another tab is not offered again.
  Sign-out empties Submit's copies in the browser and in the tab that signs out; another tab's copy carries its owner
  and is only given to the same person.
- **Templates.** A change written for the brain and a subtitle or thumbnail spec lived only on the page: a refresh lost
  them. Kept for seven days in this browser, for the person who typed them, and back when the same form is opened, with
  the usual "Restored your unsaved text" line. Cancel on a spec, Discard or a finished save drops them.
- **Templates, sending twice or for ever.** Drawn again while a change was on its way, the Send button could be pressed a
  second time, and a send that failed then kept saying "Sending". One send at a time now, and the failure is shown.
- **Filming plans.** The same keeping for the link and the notes. And saving the notes put back the old link when somebody
  else had replaced it while the form was open: a box left alone now sends what is there now.

Test: `docs/syncview-design/tests/smaller-pages-words-kept-browser.js`, four parts, each fails on the older code.
Undo: revert the commit. No server function, no database step.
