# Weekly off-site backup

Replaces the GitHub `track-b-backup` workflow (dead since GitHub Actions can no
longer be relied on). The GitLab nightly `supabase-offsite-backup` keeps running;
this is a second, independent copy.

- **Worker** `workers/weekly-backup` (Cloudflare, cron Sundays 07:17 UTC) calls
- **Edge Function** `weekly-backup`, which exports every `public` table in one
  read-only snapshot to gzipped JSON lines, signs it (HMAC-SHA256) and uploads
  `syncview-weekly-<time>.jsonl.gz` plus `<file>.manifest.json` (size, SHA-256,
  HMAC, row count per table) to the "SyncView Backups" Shared Drive.
- Keys live only in Edge Function secrets and the Worker. None in GitHub.

## Keys

Edge Function secrets (Supabase dashboard, Edge Functions, Secrets):
- `WEEKLY_BACKUP_KEY`: a long random string (same value in the Worker).
- `WEEKLY_BACKUP_HMAC_KEY`: a second long random string. Keep a copy in the
  password manager: it is needed to verify a backup.
- `WEEKLY_BACKUP_DRIVE_FOLDER_ID`: `0ANI53zdcPDVdUk9PVA` (the root of the "SyncView Backups" Shared Drive).
- `WEEKLY_BACKUP_GOOGLE_CREDENTIALS_JSON`: a JSON key of `syncview-backup@syncview-501919.iam.gserviceaccount.com`, already a
  Content manager of the "SyncView Backups" Shared Drive.

Worker secret: `WEEKLY_BACKUP_KEY` (same value as above).

Deploy the Worker once: `cd workers/weekly-backup && npx wrangler deploy && npx wrangler secret put WEEKLY_BACKUP_KEY`.

## Verify and restore (manual)

1. Download the `.jsonl.gz` and its manifest.
2. `openssl dgst -sha256 -hmac "$WEEKLY_BACKUP_HMAC_KEY" file.jsonl.gz` must equal `hmac_sha256`.
3. Each `{"table":...}` line starts a table; each following `{"row":...}` line is
   one row (`jsonb_populate_record` into a scratch project). Rehearse into a
   scratch project, never production.
