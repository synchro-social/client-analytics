# The server accepts a personal pass in place of a shared staff key

- **Why:** the owner wants each person to sign in with their own Google account, so a person who leaves is locked out without a new
  shared key for everybody. This is step 1 of 4 ([STAFF_SIGN_IN.md](../STAFF_SIGN_IN.md)); nothing visible changes and no pass exists yet.
- 55 functions wrap their handler in `withStaffPass`. A pass is looked up fresh on each request and handed on as the role key of the
  person's own role, under their own name. Requests without a pass go straight through. `key-verify` answers for a pass by itself.
- New tables `staff_logins` and `staff_passes`, server only, passes stored as SHA-256. The functions work without them.
- **Known and left:** functions that read `member_id` from the body still trust it inside the role, as before.
- Guards: `test/staff-pass.js`, `test/key-verify-behavior.js`. Undo: revert the merge; the tables can stay, or run the ROLLBACK file.
