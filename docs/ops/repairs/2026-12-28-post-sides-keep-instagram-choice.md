# Looking at another side of the Post tab keeps Trial reel and Carousel

- **Why:** a desktop test found it. Trial reel ticked on the Instagram side, then a press on Facebook, YouTube or LinkedIn
  and back, came back unticked, with nothing said: the trial would then go to the followers' feed. Carousel went back to
  Reel the same way.
- The Instagram side's choice is now kept while another side shows, also over a refresh there.
- Guards: `test/post-networks-browser.js`, part 4c. Undo: revert the merge.
