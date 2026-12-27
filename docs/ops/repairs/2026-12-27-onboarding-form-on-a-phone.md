# The onboarding form on a phone, one question at a time

2026-12-27. Status: built behind the switch `phone_ui_v1`, with its own word `"form": true` in it (nobody has it yet).

- **Before:** one page of about 12,000 pixels, small boxes an iPhone zooms into, small buttons.
- **Now, on a phone that has it:** a list of the steps with what is done, then one question on the screen with one button above the keyboard. Back goes one question back, a reload opens the same question, and before sending it lists what is missing.
- **How it stays safe:** the form itself (`src/index/100`) is not copied. It stays whole in the page with its own saving, safe copies and Submit; `485-form-phone.js.part` only says which questions are shown. A question added to the form shows up by itself.
- **Without the switch:** the long page as before. A phone that opens the form reads the switch once, one small request more than before.
- **To turn it on:** add `"form": true` to the value of `phone_ui_v1`. To see it in one browser: open the app once with `?phone=new`, then the form.
- **Test:** `test/phone-form-browser.js` fills in both forms on the long page and on a phone and compares what is sent.

2026-12-27, later: after "Answer them", Next goes to the next missing answer and then back to the end (it walked through every question before). Send stands at the bottom of the last screen like every button before it, and says Send. The phone's Back from "See all steps" goes back to where the list was opened. A step that was only looked at says Optional or "1 of 2", not Done; "tap the dot"; a page's title is no longer repeated above its field. NOT PROVEN: the real save. The form sends to an n8n workflow that alerts the team, so there is no quiet way to try it; the phone form uses the long page's own send, unchanged.
