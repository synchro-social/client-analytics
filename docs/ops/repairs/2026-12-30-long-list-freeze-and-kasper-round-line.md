# 30 Dec 2026: the long SyncLinear list froze while loading; Kasper's round line was cut off

- **Freeze.** The Today page had one style rule with a catch-all after a sibling sign (`.tdy-open ~ *`). Such a rule makes
  the browser restyle the whole page each time rows are added anywhere. On a practice list of 9,000 issues this cost
  about 48 seconds of restyling, in freezes of up to 1.5 s. The rule now names what follows (`.tdy-open ~ .tdy-cn`);
  the same run had no restyle freeze. Never write `~ *` or `+ *` in the style files.
- **Kasper's review card** between 861 and 1199 px wide cut "Back after tweaks, round 2" to "Back after". It now sits
  under the date.
