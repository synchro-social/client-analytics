# New client list: a later start is not a late form, and the 30th and 31st count

- **Why:** a client agreed to start later, and the list would have called their form late three days after the email. The view also
  skipped calendar dates on the 30th and 31st, so posts on those days were missing from "scheduled ahead" and "missed".
- **What changed:** `client_onboarding_tracker.form_due`, empty by default; `client_onboarding_list_v1` uses it for the form limit,
  counts every real date and ignores an impossible one.
- **Closed:** still nothing granted to `anon`, `authenticated` or `service_role`.
- Guard: `scripts/client-onboarding-list-proof.sql` on a throwaway database. Undo:
  `20261224210000_client_onboarding_form_date.ROLLBACK.sql`, by hand.
