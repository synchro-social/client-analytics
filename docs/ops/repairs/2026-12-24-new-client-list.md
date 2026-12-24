# One list of new clients in the database

- **Why:** a signing with no payment, and an onboarding form that never came back, had nobody watching them. The owner chose the
  database as the place where the operations supervisor checks new clients (24 December).
- **What changed:** two closed tables, `client_onboarding_tracker` and `client_onboarding_dates`, and two reads:
  `client_onboarding_list_v1` (step, what is late, what comes up, what nobody recorded) and `client_onboarding_missing_v1` (clients
  with no row yet). Facts that exist elsewhere are read from there. Applied to the live database on 24 December.
- **Closed:** row security on, no policies, and nothing granted to `anon`, `authenticated` or `service_role`. Checked live.
- **Known and left:** no page shows it. Kickoff, filming and last contact are typed by whoever checks.
- How to use it: `docs/ops/CLIENT_ONBOARDING_LIST.md`.
- Guard: `scripts/client-onboarding-list-proof.sql` on a throwaway database. Undo: `20261224050000_client_onboarding_list.ROLLBACK.sql`, by hand.
