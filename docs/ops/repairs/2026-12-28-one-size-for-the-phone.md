# One scale of sizes for the whole phone version

28 Dec 2026. Follows `2026-12-28-new-phone-interface-first-days.md`. After trying it on an iPhone the owner found the phone version too big, and sent screenshots of X and Instagram: their sizes are "the standard for all font and all rest". Taken over are the sizes and proportions, not the look (no round pill buttons).

**What was measured in them** (iPhone, 402 points wide): name of a page about 22, a heading 17 to 18, a name and what is read 15, the second line 13 to 14, words under a sign 10 to 11; signs 21 to 24; a row with a sign about 46 to 53 high, a row with a picture about 72; the bar at the bottom about 60.

**What is ours now** (025, `--svp-t1` to `--svp-t7`): 22, 18, 16, 15, 13.5, 12.5 and 11. Every style of the new screens and of the older pages in their phone dress (025 to 028h) takes its size from there; `test/phone-one-scale.js` refuses a size written anywhere else. No letters bolder than 700. A post's picture in a row has one size on every page (`--svp-pw`, `--svp-ph`: 48 by 64); on Today, where the picture is the work, 88 square.

- Rows went from 52 to 60 high to 46 to 48, buttons from 50 to 56 to 46, the bottom bar from 66 to 60, signs from 24 to 22.
- What stays: everything a finger taps is at least 44 high; everything typed in is at least 16, else an iPhone zooms into it; a phone set to larger text still gets larger letters (`--svp-text`).
- The grey pieces shown before the content (030 and the scripts) have the new sizes, so nothing jumps.
- Not in it: the onboarding form (485), whose switch is off.

Checks: `phone-one-scale.js`, and `phone-new-browser.js` where it measured two buttons at their old height.
