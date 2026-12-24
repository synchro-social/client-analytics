# Staff can sign in with Google, or with an emergency code

- **Why:** step 2 of 4 of [personal staff sign-in](../STAFF_SIGN_IN.md): each person signs in as themselves instead of with a shared role key.
- New function `staff-sign-in` checks Google's token itself (no Supabase Auth, no Google secret) and gives the browser a personal pass, kept and
  sent where the role key was. The sign-in card shows Google's button first; role keys and emergency codes are one press away and unchanged.
- The staff menu moves a signed-in person over to Google, and gives admins the Emergency codes window. Signing out cancels the pass.
- Behind the flag `staff_google_sign_in`, for the owner first. With the flag off, missing or not answered, the card is the old one.
- **Known and left:** the button cannot work on preview addresses (Google wants each address registered). A browser inside another app may block
  Google's window: the card then says so and shows the other ways.
- Guards: `test/staff-sign-in.js`, `google-sign-in-browser.js`. Undo: the flag to `off`, or revert the merge.

Found in the reviews before the merge and fixed: a code, and every sign-in made with it, now ends when the admin it came from is no
longer an active admin (they have seen the code), and
somebody signed in with a code cannot make another one. The page's `no-referrer` rule made Google refuse to draw its button for our site; while
the card is open the site's address, never the page's, is told. Seen with Google's real script at the real address. The browser test fakes
Google's script, so it only checks that rule, not Google.
