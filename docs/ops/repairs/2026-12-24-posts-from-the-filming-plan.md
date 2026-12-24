# Create Post can make the posts from the client's filming plan

- **Why:** account managers copied names, numbers and texts from the plan's Google Doc into SyncView, video by video. The owner saw the
  drawings on 23 December and said yes.
- **What it does:** Create Post on the Calendar opens on the videos of the plan's newest part. Tick them, change a name or a text if
  needed, and create. Each post gets the plan's name, its number in a new batch, and its text as the video task's description with a link
  to the plan. "Type them" is the window as it was. Clients without a plan, or with an empty one, see the old window. So does Samples.
- **Nothing is ticked at first, on purpose:** ticking all by default would make double posts out of a plan that is partly on the calendar.
  A video with the same name as a card is grey. A card that was renamed since is not recognised.
- **Reading the plan** (`filming-plan-tabs?videos=<client>`, `videos.mjs`): staff key first, then only the Doc saved as that client's plan,
  never one the caller names. Read fresh from Google each time, kept in the open page for a minute, never in a table or a log.
  The browser stores yes or no (does this client's plan have videos) and, like every Create Post draft, what was ticked and rewritten.
- **Saving is unchanged:** the same request to `production-write`, the same receipt, the same retry. The request now carries the text of
  each video and, in a new batch, the plan's own numbers. A create that got no answer is restored with its own names and texts.
- **Nothing written is lost:** the draft holds both halves of the window, whichever is open, and a create drops only the half it made.
  When the Doc is edited meanwhile, a video is found again by its name, or by its number when the name is mostly the same. One that is
  gone stays as it was if it was open or rewritten. A tick that can't be kept is said in one line.
- **Thumbnail titles** (`tabByPostName`): the automatic title looked for "Video 3" in the plan of the month the post was made in. Posts made
  in December from January's part would have got December's title. It now takes the one part that holds the post's name word for word, and
  decides by the month as before when there is none or more than one.
- **Looked at, read only:** every current client's plan. Each newest part with videos in it reads well. Left as they are: a plan that skips
  numbers shows the same gaps, and older parts in another style of writing are not offered.
- **Known and left:** at most 50 videos with thumbnails in one create, the limit the server already had.
- Guards: `test/filming-plan-videos.js`, `test/create-post-plan-browser.js`, and the Create Post suites that were there.
- Undo: revert the merge. No table, no switch.
