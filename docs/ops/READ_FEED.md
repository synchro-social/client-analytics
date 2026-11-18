# read-feed: read-only post feed for an outside helper

`supabase/functions/read-feed` answers `GET` only. It lets an outside helper (for
example a client's own assistant checking upcoming posts against a checklist)
READ a few clients' calendar posts and scheduled uploads. It has no write,
approve or comment path; every other method answers 405.

## Calling it

    GET https://<project>.supabase.co/functions/v1/read-feed
    Authorization: Bearer <token>

Optional query: `client=<one of the token's slugs>`, `from=YYYY-MM-DD`,
`to=YYYY-MM-DD` (default yesterday to 45 days ahead, at most 120 days).
The answer lists, per client: `posts` (card id, name, date, status, platforms,
caption, alt caption, CTA, asset and thumbnail links, post link, review
statuses and approval times) and `scheduled_uploads` (Instagram and TikTok
queue rows: title, time, status, link). Up to 1000 rows per list.

## Tokens

One row per helper in `public.read_feed_tokens`: a label, the SHA-256 of the
token, and the client slugs it may read. The token itself is never stored and
never goes in this repo; the supervisor gives it to the owner privately.
No browser role can read the table.

Make one (SQL, as the database owner): generate 48 random URL-safe characters,
then `insert into public.read_feed_tokens(label, token_sha256, slugs)
values ('<who>', encode(sha256('<token>'::bytea),'hex'), array['<slug>', ...]);`

Revoke: `update public.read_feed_tokens set revoked_at = now() where label = '<who>';`
`last_used_at` shows when it was last used.
