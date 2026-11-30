-- Refusal receipts keep the two codes the trial version card raises in the page:
-- card_save_failed (a swap could not save the card's thumbnail, caption and call
-- to action) and trial_swap_moved (a save refused because another version became
-- the card since the board loaded). Both are now on BROWSER_REFUSAL_CODES in
-- supabase/functions/_shared/write-refusal-codes.mjs; without this rule the
-- receipt insert would refuse them (test/write-refusal-browser-codes.js).
--
-- Apply BEFORE deploying the matching write-diagnostics. Reversed, nothing
-- breaks: the insert refuses, the beacon is fire-and-forget, and that one
-- receipt is lost. Additive and safe to re-apply: each code is OR-ed onto the
-- current rule (the same way 20260928060000 added network_failure), only when
-- it is not there yet. No grant or revoke; only the check constraint changes.
begin;
do $do$
declare def text;
begin
 select pg_get_constraintdef(oid) into def from pg_constraint
  where conrelid='write_refusal_diagnostics.receipts_v1'::regclass and conname='receipts_v1_code_check';
 if def is null then raise exception 'receipts_v1_code_check missing'; end if;
 if position('card_save_failed' in def)=0 then
  execute 'alter table write_refusal_diagnostics.receipts_v1 drop constraint receipts_v1_code_check';
  execute 'alter table write_refusal_diagnostics.receipts_v1 add constraint receipts_v1_code_check check (('
    || substring(def from '^CHECK \((.*)\)$') || ') or code = ''card_save_failed'')';
 end if;
end $do$;
do $do$
declare def text;
begin
 select pg_get_constraintdef(oid) into def from pg_constraint
  where conrelid='write_refusal_diagnostics.receipts_v1'::regclass and conname='receipts_v1_code_check';
 if def is null then raise exception 'receipts_v1_code_check missing'; end if;
 if position('trial_swap_moved' in def)=0 then
  execute 'alter table write_refusal_diagnostics.receipts_v1 drop constraint receipts_v1_code_check';
  execute 'alter table write_refusal_diagnostics.receipts_v1 add constraint receipts_v1_code_check check (('
    || substring(def from '^CHECK \((.*)\)$') || ') or code = ''trial_swap_moved'')';
 end if;
end $do$;
commit;
