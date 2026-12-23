-- "Done" and "Not done, because" on a Frame.io note (owner, 23 Dec 2026). Frame.io's API has no replies and lets only a
-- comment's own author change it, so the editor's tick on it is kept here. Read and written only by frame-notes.
-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.frame_note_ticks') is not null
-- Undo: drop table public.frame_note_ticks; (the notes then show without ticks)
begin;
set local lock_timeout = '5s';
create table if not exists public.frame_note_ticks (
  comment_id uuid primary key,
  state text not null check (state in ('done', 'not_done')),
  reason text not null default '' check (char_length(reason) <= 300),
  by_member uuid not null,
  by_name text not null default '',
  at timestamptz not null default now()
);
alter table public.frame_note_ticks enable row level security;
revoke all on table public.frame_note_ticks from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.frame_note_ticks to service_role;
commit;
