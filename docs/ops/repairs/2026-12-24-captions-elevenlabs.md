# Captions: ElevenLabs writes down the video's words, not Replicate

- **Why:** the owner no longer wants Replicate (24 Dec 2026). It was used in one place only, `caption-generate`; the Replicate steps in the n8n video workflow are switched off and connected to nothing.
- **What changed:** `caption-generate` sends the Frame.io file's link to ElevenLabs speech to text (Scribe v2), with the key SyncMate already uses. One request instead of start and poll. "Too many at once" (429) still waits and tries again; a cancel still stops the wait. Everything after the words (prompt, voice, saving) is unchanged.
- **Numbers on the day:** 13 captions in December; SyncMate had 737 finished transcriptions since October, about 5 seconds each. Word errors on artificialanalysis.ai: Whisper Large v3 at Replicate 9.92%, Scribe v2 2.11%.
- **Cost:** 330 plan credits a minute of video, from the credits the team shares. When they run out the card says so.
- Guards: `test/caption-generate-source.js`, `qa/caption-generate/function-run.ts` (by hand). Undo: revert the merge, and keep `REPLICATE_API_TOKEN` until the change has run for a while.
