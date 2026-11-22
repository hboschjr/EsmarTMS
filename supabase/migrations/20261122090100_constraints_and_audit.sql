-- ---------------------------------------------------------------------------
-- 20261122090100_constraints_and_audit.sql
--
-- PR2 - the constraints and the audit trail of the PR1 review should-fixes
-- (the plan of Kimi K3.1 Pro, thinking high - rule 15o).  The five applied
-- migrations stay untouched.
--
-- The items of this file and their one line root cause:
--
--   item  1  the length constraint of the reason of a GIT override strips the
--            whitespace but COUNTS U+00AD, U+180E, U+200C, U+200D and U+2060,
--            so a reason of ten invisible characters and one letter passes.
--   item 10  the append only trigger covers UPDATE and DELETE only, so
--            TRUNCATE wipes the whole audit trail in one statement.
--   item 11  `legs.status` is unrestricted text apart from its default, so a
--            leg may carry any status at all.
--   item 14  private.audit_log_append_only() has no `set search_path = ''`,
--            so it runs with the search path of the caller.
--
-- Every constraint is dropped before it is added again, so that the file may
-- be applied twice without a complaint.
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- item 1 - the invisible characters do not count towards the reason
--
-- The whitespace was already stripped; the characters that are NOT whitespace
-- but are invisible were not: U+00AD (SOFT HYPHEN), U+180E (MONGOLIAN VOWEL
-- SEPARATOR), U+200C (ZERO WIDTH NON-JOINER), U+200D (ZERO WIDTH JOINER) and
-- U+2060 (WORD JOINER).  The rule of the letter or the digit stays as it is.
-- ===========================================================================
alter table public.git_overrides
  drop constraint if exists git_overrides_reason_length_check;

alter table public.git_overrides
  add constraint git_overrides_reason_length_check check (
    length(regexp_replace(reason,
                          U&'[[:space:]\00a0\0085\00ad\1680\180e\2000-\200d\2028\2029\202f\205f\2060\3000\feff]',
                          '', 'g')) >= 10
  );

comment on constraint git_overrides_reason_length_check on public.git_overrides is
  'At least 10 characters that are neither whitespace nor invisible (U+00AD, U+180E, U+200C, U+200D, U+2060 included).';

-- ===========================================================================
-- item 11 - the status of a leg is one of the approved statuses
--
-- The approved statuses mirror the lifecycle of the load: planned, active,
-- delivered, cancelled.  A later PR may widen the list - with a new
-- migration.
-- ===========================================================================
alter table public.legs
  drop constraint if exists legs_status_check;

alter table public.legs
  add constraint legs_status_check check (
    status in ('planned', 'active', 'delivered', 'cancelled')
  );

comment on constraint legs_status_check on public.legs is
  'The status of a leg is planned, active, delivered or cancelled.';

-- ===========================================================================
-- item 14 - the search path of the append only function is pinned
--
-- private.audit_log_append_only() names no relation, so the empty search path
-- costs it nothing.  The function is recreated with the setting; a recreated
-- function keeps its owner and its grants, and the grants are re-stated
-- anyway.
-- ===========================================================================
create or replace function private.audit_log_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append only: % is not allowed', tg_op;
end
$$;

revoke all on function private.audit_log_append_only() from public, anon, authenticated;

-- ===========================================================================
-- item 10 - the audit trail may not be truncated
--
-- The same function as the row trigger - the refusal of the TRUNCATE is the
-- refusal of the append only trail.
-- ===========================================================================
drop trigger if exists audit_log_trg_append_only_truncate on public.audit_log;

create trigger audit_log_trg_append_only_truncate
  before truncate on public.audit_log
  for each statement execute function private.audit_log_append_only();

commit;
