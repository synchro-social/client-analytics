# Weekly off-site backup

Replaces the GitHub `track-b-backup` workflow (dead since GitHub Actions can no
longer be relied on). The GitLab nightly `supabase-offsite-backup` keeps running;
this is a second, independent copy.

- **Worker** `workers/weekly-backup` (Cloudflare, cron Sundays 07:17 UTC) calls
- **Edge Function** `weekly-backup`. The database is about 1 GB of JSON, too
  much for one call (256 MB memory, 2 s CPU), so the backup runs as a chain:
  each call reads a few table pages at a time until it has ~8 MB, gzips and
  signs (HMAC-SHA256) that slice, uploads it as `part-NNNN.jsonl.gz` into a new
  folder `syncview-weekly-<time>` in the "SyncView Backups" Shared Drive, then
  starts the next call itself. The last call writes `manifest.json` (each
  part's size, SHA-256 and HMAC, rows per table). One read takes at most
  32 table pages and about 4 MB of text (since 30 Dec 2026: on 27 Dec a few very big
  rows filled the memory and the run stopped after 117 parts). **A folder without
  `manifest.json` is a failed run.** The daily off-site check (synchro-pipelines
  `offsite-backup/verify.py`, 14:00 UTC) goes red when the newest folder is over a
  week old, has no manifest or misses a part. Tables are read minutes apart, so it is
  not one single-moment snapshot. Measured 15 Dec: about 2 s per part, the whole run about 13 minutes.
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

1. Download the run folder.
2. For each part, `openssl dgst -sha256 -hmac "$WEEKLY_BACKUP_HMAC_KEY" part-NNNN.jsonl.gz` must equal its `hmac_sha256` in manifest.json.
3. Read the parts in order. Each `{"table":...}` line starts a table; each following `{"row":...}` line is
   one row (`jsonb_populate_record` into a scratch project). Rehearse into a
   scratch project, never production.
