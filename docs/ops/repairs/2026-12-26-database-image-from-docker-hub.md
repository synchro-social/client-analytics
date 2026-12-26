# The F27 rollback proof gets its test database from Docker Hub

- **What happened (26 Dec 2026):** `f27-team-rollback-proof` failed twice in 12 minutes on a CRM change before running anything. `public.ecr.aws` answered "toomanyrequests: Data limit exceeded" to all six pulls of `postgres:17.11`.
- **Now:** the same image and version comes from Docker Hub, its home. The proof itself is unchanged.
- **Undo:** put `public.ecr.aws/docker/library/` back in front of the image name in `calendar-unit-tests.yml`.
