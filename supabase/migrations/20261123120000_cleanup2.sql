-- ===========================================================================
-- 20261123120000_cleanup2.sql - THE CLEAN-UP PR 2: THE BOUNDED RETRY OF THE
-- DEADLOCK OF THE MILESTONE
-- ===========================================================================
--
-- THE MIGRATION IS TRANSACTIONAL: it begins and it commits - a failure in
-- the middle leaves the database exactly as it was.
--
-- THE ROOT CAUSE THAT THIS MIGRATION FIXES
--
--   private.leg_milestones_guard() locks the LOAD of the milestone first and
--   the LEG after it (the order of the parents of the milestone), while a
--   direct UPDATE of a leg already holds the row lock of the leg and asks
--   for the load afterwards (private.git_lock_leg()).  The two paths wait
--   for each other and PostgreSQL ends the wait with a DEADLOCK:
--
--     * the CLOSE of a load holds the row lock of the load and the trigger
--       that closes the legs asks for the row lock of the leg;
--     * the MILESTONE holds the row lock of the leg (the statement that
--       wrote it) and the guard of the milestone asks for the row lock of
--       the load.
--
--   The deadlock fails closed: the transaction that loses it changes NOTHING
--   (no bad state) - but the CALLER of the milestone sees the raw error of
--   the server ("deadlock detected").  The office sees a failed write and
--   the milestone is not there - for a reason that has nothing to do with
--   the milestone.
--
--   The order of the locks is NOT the bug and it is NOT changed here: a
--   BEFORE trigger of an UPDATE of a leg already holds the row of the leg,
--   so that path can never take the load first.  The two orders can not be
--   made consistent without a rewrite of the lock of the leg - and the lock
--   of the leg is not a part of this clean-up.
--
-- WHAT THIS MIGRATION BRINGS
--
--   ONE bounded retry of the block of the lock and of the status of the
--   parents, ON THE MILESTONE SIDE ONLY.  The block runs in a subtransaction
--   of PL/pgSQL: when the deadlock is caught, the subtransaction is rolled
--   back, the failed lock attempt is released and the block may run ONE
--   more time.
--
--   After the retry the two sides of the race are decided by the state that
--   won:
--
--     * the close committed: the retry sees the closed parent and the
--       milestone is refused with the ORDINARY refusal of the closed parent
--       (and no milestone is stored);
--     * the close rolled back: the retry sees the open parent and the
--       milestone is stored.
--
--   A SECOND deadlock propagates: the retry is bounded and the caller of a
--   milestone that deadlocks twice sees the error of the server - the same
--   as before this migration.
--
--   THE RETRY MAY NOT WAIT AGAIN - and that is the second half of the root
--   cause.  The close of the parent holds the row lock of the parent and
--   WAITS for this transaction, and this transaction waits for the row lock
--   of the parent: a second wait is a second deadlock, and the milestone
--   side would lose it again (it is the side that changed nothing).  So the
--   retry asks for the lock of the parent WITHOUT waiting (NOWAIT):
--
--     * the parent is free: it is locked and judged by its status - the
--       ordinary rules of the guard;
--     * the parent is not free: another transaction is closing it - the
--       milestone may not be written under a parent that is being closed,
--       and the caller gets the ORDINARY refusal of the closed parent and
--       never the raw error of the deadlock.
--
-- WHAT THIS MIGRATION DOES NOT BRING
--
--   * the order of the locks is not changed (the load first, the leg after
--     it - the order of the close of a load);
--   * private.git_lock_leg() and the functions of the delivered lock are NOT
--     touched;
--   * no rule of the guard is dropped: the delete is still refused, the leg
--     of the milestone is still restored on an UPDATE BEFORE the parents are
--     looked up, the parent is still locked, the parent is still judged by
--     its status and the creator and the creation time still belong to the
--     server on an INSERT;
--   * SECURITY DEFINER and the empty search path stay as they are, and no
--     application role may execute the function.
-- ===========================================================================
begin;

-- ===========================================================================
-- 1 - THE GUARD OF THE MILESTONES, WITH THE BOUNDED RETRY
-- ===========================================================================
create or replace function private.leg_milestones_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_load_id     uuid;
  v_leg_status  text;
  v_load_status text;
  v_attempt     int    := 0;
  v_locked      boolean := false;
begin
  -- a milestone is never deleted - not even by the owner of the table (the
  -- rule of the loads: a load is cancelled, not deleted)
  if tg_op = 'DELETE' then
    raise exception 'delete refused: a milestone is history and is never deleted';
  end if;

  -- A MILESTONE BELONGS TO ITS LEG FOR EVER: on an UPDATE the leg, the
  -- creator and the creation time are restored from the OLD row BEFORE the
  -- parents are looked up and locked.
  --
  -- THE ROOT CAUSE OF THE BYPASS THAT THE REVIEW OF DENNIS FOUND (PR #7,
  -- 23 Nov 2026): the guard looked up and locked the parents with
  -- NEW.leg_id and only afterwards restored new.leg_id := old.leg_id.  A
  -- statement that named an OPEN leg (the decoy) with a new comment, a new
  -- type and a new instant was therefore judged against the DECOY - the
  -- guard found an open parent and let the statement through - and the new
  -- fields were then written onto the ORIGINAL milestone, which stayed
  -- under its locked parent.  The guard has to judge the parent of the
  -- milestone that is being written and NEVER the parent that the
  -- statement names.
  if tg_op = 'UPDATE' then
    new.leg_id    := old.leg_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;

  -- the leg of the milestone
  select l.load_id into v_load_id
    from public.legs l
   where l.id = new.leg_id;

  if v_load_id is null then
    raise exception 'refused: the leg % of the milestone does not exist', new.leg_id;
  end if;

  -- THE LOCK OF THE PARENTS: the load first and the leg after it - that
  -- order, always (the close of a load closes its legs in the same order).
  -- The FOR SHARE waits for the close of the parent and the close of the
  -- parent waits for the milestone: one of the two wins and the other one is
  -- judged against the state that won.
  --
  -- THE DEADLOCK OF THE LOCK ORDER (the known and accepted one): the path of
  -- the milestone takes the LOAD first and the LEG after it, while a direct
  -- UPDATE of a leg already holds the row lock of the leg and asks for the
  -- load afterwards (private.git_lock_leg()).  The two paths can therefore
  -- wait for each other.  The order here is DELIBERATE and it is not
  -- changed: a BEFORE trigger of an UPDATE of a leg already holds the row of
  -- the leg, so that path can never take the load first - the two orders
  -- can not be made consistent without a rewrite of the lock of the leg, and
  -- the lock of the leg is not a part of BE-1.
  --
  -- THE BOUNDED RETRY (the root cause of this migration): the block below
  -- runs in a subtransaction.  When the wait ends with a DEADLOCK, the
  -- subtransaction is rolled back, the failed lock attempt is released and
  -- the block is run ONE more time.  The retry is bounded: a SECOND
  -- deadlock is propagated to the caller.  The retry is on the MILESTONE
  -- side only - the close of the load is not touched.
  --
  -- THE RETRY MAY NOT WAIT AGAIN - and that is the second half of the root
  -- cause.  The close of the parent holds the row lock of the parent and
  -- WAITS for this transaction (the row lock of the leg of the client);
  -- this transaction waits for the row lock of the parent.  A second wait
  -- is therefore a SECOND deadlock - and the milestone side would lose it
  -- again (it is the side that has changed nothing).  So the retry asks
  -- for the lock of the parent WITHOUT waiting (NOWAIT):
  --
  --   * the parent is free: it is locked and judged by its status - the
  --     ordinary rules of the guard;
  --   * the parent is not free: another transaction is closing it and this
  --     transaction waits for it - the milestone may NOT be written under a
  --     parent that is being closed, and the caller gets the ORDINARY
  --     refusal of the closed parent and never the raw error of the
  --     deadlock.
  while not v_locked loop
    v_attempt := v_attempt + 1;

    begin
      if v_attempt = 1 then
        perform 1 from public.loads lo where lo.id = v_load_id for share;
      else
        perform 1 from public.loads lo where lo.id = v_load_id for share nowait;
      end if;

      perform 1 from public.legs l where l.id = new.leg_id for share;

      select l.status into v_leg_status
        from public.legs l
       where l.id = new.leg_id;

      select lo.status into v_load_status
        from public.loads lo
       where lo.id = v_load_id;

      v_locked := true;
    exception
      when deadlock_detected then
        -- ONE retry: the subtransaction above is rolled back, so the failed
        -- lock attempt is released and the block may run again.  A second
        -- deadlock is propagated.
        if v_attempt >= 2 then
          raise;
        end if;
      when lock_not_available then
        -- the parent is being closed by another transaction: the milestone
        -- may not be written under it - the ordinary refusal of the closed
        -- parent, never the raw error of the deadlock.
        raise exception 'refused: the load % is being closed and may not carry a milestone',
          v_load_id;
    end;
  end loop;

  -- a milestone locks with its parent - and there is NO management exception
  -- with a reason in BE-1
  if v_leg_status = any (private.locked_statuses()) then
    raise exception 'refused: the leg % is % and may not carry a milestone',
      new.leg_id, v_leg_status;
  end if;

  if v_load_status = any (private.locked_statuses()) then
    raise exception 'refused: the load % is % and may not carry a milestone',
      v_load_id, v_load_status;
  end if;

  if tg_op = 'INSERT' then
    -- the creator and the creation time belong to the SERVER
    new.created_by := auth.uid();
    new.created_at := now();
  end if;

  return new;
end
$$;

-- ===========================================================================
-- 2 - THE PRIVILEGES OF THE FUNCTION: NO APPLICATION ROLE MAY EXECUTE IT
--
-- The function is the guard of the milestones - the triggers of the database
-- call it and a client may not.  The privilege of BE-1 is stated again
-- here, because the function was replaced.
-- ===========================================================================
revoke all on function private.leg_milestones_guard() from public, anon, authenticated;

commit;
