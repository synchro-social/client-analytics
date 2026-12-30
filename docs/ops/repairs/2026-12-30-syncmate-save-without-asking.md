# SyncMate saves lasting things without asking

2026-12-30. The owner decided: save lasting client facts and rules (knowledge page and video profile) without asking
him, and ask only when one looks odd (it goes against what is saved, it is unclear, or it may be for one video only).

- One shared sentence (`ASK_ONLY_ODD` in profile.mjs) now says this in the server instructions, the brain_change and
  studio_profile_save descriptions, the profile reminders, the save check and the recap answer.
- The first draft of a video profile is no longer "save only after they agree": it is saved and reported, with undo.
  The one test that expected the old wording now expects the new one.
- Recap facts: a line over 300 characters that names its speaker was asked for a speaker again, because the line was
  cut before the check. It is checked whole now and only the repeat is cut.
- The recap answer says why the speaker matters: only (client), (Kasper) or (account manager) lines can become a saved
  look rule on their own.
- Undo and the activity log are unchanged. To undo this change, revert the pull request.
