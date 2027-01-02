# Posting: a TikTok tab closed during the last step lost the key, so the next press posted again

- **Why:** found in testing. The TikTok side wrote the press's key down only after an answer or an error. A closed or
  killed tab hears neither. It is now written before the call, as the Instagram side does. Guard: `test/tiktok-upload-browser.js`.
