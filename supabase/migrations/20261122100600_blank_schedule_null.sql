-- 20261122100600_blank_schedule_null.sql
--
-- A BLANK payment schedule is stored as MISSING (NULL) - it is NOT refused
--
-- Herman, 22 Nov 13:03 SAST (Dennis, the must-fix 9 of the review round 1):
-- a payment schedule is an ESTIMATE and it may change, so a MISSING schedule
-- is allowed and it confirms exactly like any other schedule.  The root cause
-- of the old behaviour: the must-fix 9 treated a BLANK schedule as an ERROR
-- at the confirmation ("payment schedule refused: a blank payment schedule can
-- not be confirmed").  A blank schedule has to MEAN a missing one, so the
-- SERVER stores it as NULL - for every role, on the INSERT and on the
-- UPDATE.
--
-- THE TEST OF "BLANK" (the same visible characters test as the reasons):
-- no VISIBLE character is left after the whitespace and the invisible
-- characters are stripped - private.visible_text() strips the ordinary
-- spaces, the tabs, the newlines, the carriage returns, U+0085, the no-break
-- space U+00A0, the zero width space U+200B, U+FEFF, U+2060, U+180E, U+200C,
-- U+200D and U+00AD.  A schedule is blank when NOTHING is left - a schedule
-- that holds a visible character that is not a letter or a digit ('-') is NOT
-- blank and it stays as it is.
--
-- The change of the review round 1 is REVERSED here: the function
-- private.transporters_payment_schedule_guard() is replaced and the refusal
-- is gone.  The normalisation is a BEFORE trigger of its own, and it runs
-- BEFORE the guard of the transporters (the name of the trigger sorts before
-- 'transporters_trg_guard'): the guard then works on the values that are
-- STORED, so a change of a real schedule to a blank schedule IS a change of
-- the schedule (the confirmation that belonged to the old schedule is
-- cleared) and a blank over a missing schedule is NO change at all.
-- ---------------------------------------------------------------------------
begin;

-- ---------------------------------------------------------------------------
-- 1 - the refusal of the review round 1 is gone
--
-- The function is replaced as a whole and the rest of it stays as it was: a
-- missing payment schedule is confirmed exactly like it was confirmed before
-- this migration (P3R1-Y1).
-- ---------------------------------------------------------------------------
create or replace function private.transporters_payment_schedule_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- the rule of the review round 1 - "a BLANK payment schedule can not be
  -- confirmed" - is REMOVED (Dennis/Herman, 22 Nov 13:03 SAST): a blank
  -- schedule means a missing schedule and a missing schedule is allowed.
  -- The normalisation of the blank is in
  -- private.transporters_blank_schedule_guard().
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 2 - the normalisation: a blank payment schedule is stored as MISSING
--
-- The server takes the schedule away before anything else looks at it, so
-- the value that is STORED is NULL and every rule of the transporters works
-- on that value.
-- ---------------------------------------------------------------------------
create or replace function private.transporters_blank_schedule_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_schedule is not null
     and private.visible_text(new.payment_schedule) = '' then
    new.payment_schedule := null;
  end if;

  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 3 - the trigger
--
-- The trigger of the review round 1 (transporters_trg_payment_schedule) is
-- dropped and the normalisation gets a trigger of its own.  It fires on the
-- INSERT and on the UPDATE, and its name sorts before the name of the guard
-- of the transporters (transporters_trg_guard) - PostgreSQL fires the
-- triggers of the same kind in the alphabetical order of their names.
-- ---------------------------------------------------------------------------
drop trigger transporters_trg_payment_schedule on public.transporters;

create trigger transporters_trg_blank_schedule
  before insert or update on public.transporters
  for each row execute function private.transporters_blank_schedule_guard();

-- ---------------------------------------------------------------------------
-- 4 - the privileges: the new function is private to the server
-- ---------------------------------------------------------------------------
revoke all on function private.transporters_blank_schedule_guard()
  from public, anon, authenticated;

commit;
