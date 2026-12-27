# Phones and Safari: a blank strip, a hidden reason, a form cut off, Month back at the top

Found by a pass over the client link, the review page, the staff pages and the onboarding form in WebKit (Safari's engine, close to
Safari but not a real iPhone) and Firefox, on phone, tablet and laptop sizes.

- **A blank strip above Month, Week and the Sheet.** A client on a phone who left Review from the Caption step found 136 px of nothing
  under the tabs. The room kept for the answer bar on that step (`--pv`) also applied to the tab bar that stands over the other views.
- **The reason of a refused change was out of sight.** A change that could not be saved took the page up to "Not saved. ..." and the box
  that opens again, still empty at that moment, pulled it down again (`_rsRevealField`). An empty box now leaves the page alone for 1.5 s
  after a refusal. The words were never lost.
- **The onboarding form's Style part was cut off at the right on phones up to about 390 px**, the required subtitle choice included. The
  choices now share the width. The form's fields were 14.4px, and an iPhone zooms the page in on a tap in anything under 16px: 16px on phones.
- **Month went back to the top in WebKit** when the posts took the skeleton's place, so today was out of view, or a person who had
  scrolled was thrown up. The place is put back after the draw (`_calRenderBody`). Chromium keeps it by itself.
- Guard: `test/client-phones-safari-browser.js`, Chromium and WebKit. Each part fails without its fix. Undo: revert the merge.
- Known and left: in WebKit the Sheet's skeleton is 10 px shorter than a loaded card (1 or 2 px a row); on a tablet the Sheet's caption
  text is under 16px, so an iPad may zoom in on a tap; an "In progress" bar in Month can lose its last pixel at 1280 in WebKit.
