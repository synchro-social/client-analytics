# The CRM's tabs look and read as one product

- **Why:** the owner was not sure the CRM was finished enough to hand on. A walk through every tab, on a computer, a phone and a
  half-screen window, light and dark, found small faults and several habits per tab.
- Faults fixed: grey words were too pale to read (about 1.9 to 1 against the page); the chosen answer and the main buttons on a person's
  page could not be seen in dark; "Showe d up" was broken over two lines on a phone; names of sources ran into each other on the phone's
  lead paths; a person's page showed a source's code instead of its name; some bold text was thin because two font lines were not valid;
  the menu moved when Back appeared; on a client's page Back was at the bottom only; Ads ran off a half-screen window and the list cut
  almost every word there (the list now shows six columns between 721 and 1040 px).
- While scrolling, the column headings of the list, Ads and Report floated 60px down, with rows showing above them. They stay at the top.
- One look: 8px corners everywhere, flat tints, one title size, one style for every switch, chosen answer and main button, section
  titles in sentence case, names on Ads the same as on the list. A person's page no longer says Showed and Outcome twice, and leaves out
  an empty Source ad or Cash collected.
- **Known and left:** in the list between 721 and 1040 px, Source ad, Outcome and Cash are on the person's page only.
- Guards: `crm-hub-browser.js` (Back and the menu), `crm-tabs-browser.js` (no broken words, Ads at three widths), `crm-leads-browser.js`
  (the chosen answer in light and dark). Undo: revert the merge.
