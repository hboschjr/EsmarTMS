-- ---------------------------------------------------------------------------
-- 20261122101400_pr3_review_r6b.sql
--
-- PR3 - REVIEW ROUND 6B (Tommy's owner check of the round 6, at head
-- daab378): ONE gap in the final invariant of the round 6 - the invariant
-- never judged the DELIVERED legs of a CANCELLED load.
--
-- THE ROOT CAUSE (one early return that was too wide):
--
--   private.loads_git_invariant() (101300:271-298) is the AFTER CONSTRAINT
--   trigger of the loads: it judges EVERY delivered leg of the load at the end
--   of the statement, whatever the route of the write was.  But it began with
--   this early return:
--
--     if new.status = 'cancelled' then
--       return null;
--     end if;
--
--   The reason of the early return was "a cancel is never blocked" - and that
--   is true of the CANCEL itself.  It was NOT true of the whole load: a
--   cancelled load may still hold a DELIVERED leg.  The cancel of a load only
--   moves its OPEN legs to `cancelled` (100500:83-104 - a leg that was
--   delivered BEFORE the cancel stays delivered with its snapshot), so a load
--   whose leg 1 was delivered before the cancel keeps a DELIVERED leg with a
--   server owned cover snapshot.
--
--   The early return therefore took the invariant out of the game for every
--   load UPDATE of a cancelled load:
--
--     * the Management edit of a cancelled load that raises its value
--       (the load goes over the cover of the delivered leg), and
--     * a cancel and a raise in ONE statement (the load is cancelled AND its
--       value is raised above the cover in the same UPDATE).
--
--   The older BEFORE guards refuse those writes today - the lock of the closed
--   load (private.loads_delivered_lock()) and the re-check of the guard of the
--   load (private.loads_guard()) - but the invariant is meant to be the ONE
--   final check whatever the route (Max).  Max's rule exempts a CANCELLED
--   LEG, not a cancelled LOAD: the checker of a leg (private.
--   git_assert_delivered_leg) already skips every leg that is not `delivered`,
--   so a CANCELLED leg stays exempt without this early return.
--
-- THE FIX: the early return is GONE.  private.loads_git_invariant() judges
-- EVERY delivered leg of the load whatever the status of the load is.  A plain
-- cancel still works: the value of a load that is cancelled is within the
-- cover of the snapshot of its delivered leg (that is the state the delivery
-- checked), and the legs that the cancel closes are `cancelled` - and a
-- cancelled leg is exempt.
--
-- NOTHING ELSE CHANGES:
--   * private.git_assert_delivered_leg(), private.git_override_covers() and
--     private.legs_git_invariant() stay exactly as the round 6 left them;
--   * the trigger loads_git_invariant stays the same trigger (the function it
--     calls is replaced, so the trigger needs no change);
--   * no committed migration is edited - the files that were reviewed
--     (101000, 101100, 101200, 101300) stay exactly as they were reviewed.
--
-- The rules of the house of this migration:
--   * every function is SECURITY DEFINER with `set search_path = ''` and
--     every relation is named with its schema;
--   * the privileges of every function are stated explicitly (the global
--     default-privileges revoke of 090000 takes the PUBLIC EXECUTE away from
--     the functions that are created later, and no application role may
--     execute a function of the private schema - anon included).
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- 1 - THE INVARIANT OF THE LOADS: every delivered leg, whatever the status
--
-- The old early return ("a CANCEL is never blocked") is GONE.  The loop below
-- is the whole rule:
--
--   * it reads the STORED final rows (the constraint trigger runs at the end
--     of the statement, after the cascade that closes the open legs of the
--     load), so the legs that the cancel closed are `cancelled` - and a
--     cancelled leg is skipped by the checker;
--   * it judges EVERY delivered leg of the load: the truck, the cover
--     snapshot, the expiry against the day of the delivery and the value of
--     the load against the cover of the snapshot - a matching override may
--     approve the value and the day;
--   * the status of the LOAD is not read: a cancelled load is judged like
--     every other load, because Max's rule exempts a cancelled LEG and not a
--     cancelled load.
-- ===========================================================================
create or replace function private.loads_git_invariant() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select l.id
      from public.legs l
     where l.load_id = new.id
       and l.status = 'delivered'
     order by l.id
  loop
    perform private.git_assert_delivered_leg(r.id);
  end loop;

  return null;
end
$$;

-- ===========================================================================
-- 2 - the privileges: the function of the private schema is private to the
--      server (no application role may execute it - anon included)
--
-- The three other functions of the round 6 are not replaced here and keep the
-- revoke of 101300:326.
-- ===========================================================================
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname = 'loads_git_invariant'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;

commit;
