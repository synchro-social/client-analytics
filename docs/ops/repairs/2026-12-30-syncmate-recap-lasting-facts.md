# SyncMate asks for a saved recap's lasting facts to be saved

- **Why:** the owner's standing rule that everything is saved without anyone asking. A session recap held a lasting client rule that reached neither the video profile nor the client's knowledge page, and nothing else reads recaps.
- Saving a recap with lines under Lasting facts now answers with those lines and asks for them to be saved, skipping one-video changes and asking the person before contradicting what is saved. Also: clearer answers when a client is missing or an upload has not arrived, frame_finish no longer logs a month folder as a client, watch_video reads the file ending from the link itself.
- **Known and left:** it still relies on the chat doing the save. A daily step that reads recaps would not.
- Guards: `test/higgsfield-recap-reminder.js`. Undo: revert the merge.

2026-12-30, later: "nothing else reads recaps" above is wrong. A daily check outside this repository already copies a recap's lasting facts to the client's knowledge page, not to the video profile. SyncMate's answer now says so, and recaps are asked to say who said each fact (client, Kasper, account manager or other).
