# Client link: eight small faults from the big test

- **Why:** the owner asked for everything to be tested by hand (26 Dec 2026). These were seen on the real site, on the test client.
- **Editing a caption could cut off "Send to your team".** The words sat in a box five lines tall whatever the window, and on a short window its buttons went under the edge. The box now takes the room the caption had, and gives it up first when the window is short.
- **The Sheet's labels gave away the internal step.** A client reads "In progress" for every step inside the team, but each step kept its own colour. One colour now, as on Month.
- **"Open in Frame.io" hung over the video's edge** when the video is narrow (short window, writing a change). Only its icon is drawn there; the name stays for a screen reader.
- **Scrap clip asked about the "thumbnail";** a client reads "visual" everywhere else.
- **Notes, "Request a change"** told a client "Moves the card to Tweaks Needed" on hover. It says that the team makes the change and sends it back.
- **Onboarding form:** the empty dot under each subtitle look, a required choice, could hardly be seen on the dark page. It is drawn in the tick boxes' colour.
- **Notes on a carousel could reopen the video.** A carousel can keep its video's work item or old link with the video at N/A. Notes on the client's Sheet still offered Video, and started on it, so "Request a change" moved the video from N/A to Tweaks Needed and left the pictures as they were. A client is no longer offered a part marked N/A; the team still is. 30 current posts had that shape.
- **Onboarding form, AI avatar:** "Can we use that to build your avatar?", a required question, lost its answer on every refresh. It is only drawn once the photos or the clip are back on the form, so the restore came too early. It is put back last now.
- **Not faults:** a second Approve within 0.8 s of the first is ignored on purpose (a double click must not approve two parts); an old samples link always carries `sxr=1`, so one without it is refused.
- Guards: `test/client-sheet-calm-browser.js`, `test/client-trial-scrap-browser.js`, `test/onboarding-draft-toggle-off.js`, `test/client-notes-no-video-part-browser.js`, `test/notes-linear-routing.js`. Undo: revert the merge.
