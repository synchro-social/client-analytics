# One press is enough after writing a caption

- **Why:** found while testing the whole calendar on the live site, 26 Dec 2026. After writing in a caption longer than its resting box, the first press on Notes, "Set all to…", a status, "Show less" or a lower button of a neighbouring card did nothing.
- **Cause:** the caption folded the moment the field was left, on mouse down. The button moved from under the pointer before mouse up, so the browser gave the click to nobody.
- **What changed:** the caption folds after the press ends (`_calAfterPress`, fragment 160), and after the status menu the press opened is closed, because that menu closes when its button moves. "Show less" on a caption waiting to fold just folds it.
- Also found: the "a press is down" guard (`_calPress`) ended itself at once whenever a field lost focus, because it listened for every blur, not only the window's. Board repaints could therefore still land in the middle of a press. It now listens to the window only.
- **The wheel at some window heights:** when the cards fit whole but the last empty pixels under them did not (4 px at 1280x800 on the test client), the wheel moved the page those pixels and never slid the cards. Now only cards that are really cut off give the wheel to the page.
- **Known and left:** at the medium size the cards need about 776 px of window height, so on most laptops the wheel still moves the page (since 31 Oct). An idea with pictures is in the test report of this day.
- Guards: `test/calendar-press-after-caption-browser.js` (8 of its checks fail without the fix). Undo: revert the merge.
- **27 Dec 2026, the last case:** when the caption's save ended while the button was still held down, the board redrew right after the
  click, the caption closed and the menu that had just opened shut by itself. That redraw now waits until the menu is closed
  (`_calPressFlush`, 160). The test's saves failed until then, which hid this and made the test red now and then on a slow machine;
  they succeed now. Left: a save that FAILS while a menu is open still closes that menu, because its red line must show.
