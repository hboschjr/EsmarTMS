-- ===========================================================================
-- 20261202090000_cleanup3.sql - THE CLEAN-UP PR 3: THE LOCK OF THE FIRST
-- ATTEMPT OF THE GUARD IS NOT A CLOSE
-- ===========================================================================
--
-- THE MIGRATION IS TRANSACTIONAL: it begins and it commits - a failure in
-- the middle leaves the database exactly as it was.
--
-- THE ROOT CAUSE THAT THIS MIGRATION FIXES
--
--   private.leg_milestones_guard() locks the LOAD of the milestone first
--   and the LEG after it (the order of the parents of the milestone).
--   On the FIRST attempt it WAITS for the lock of the load (FOR SHARE) and
--   on the SECOND attempt it does NOT wait (FOR SHARE NOWAIT).
--
--   The clean-up PR 2 (20261123120000_cleanup2.sql) translated the error of
--   the lock (lock_not_available, the SQLSTATE 55P03) into the refusal of a
--   CLOSE ('refused: the load % is being closed and may not carry a
--   milestone') on BOTH attempts.  That translation is TRUE for the SECOND
--   attempt only: the parent is then known to be held by another
--   transaction, and the milestone may not be written under it.
--
--   On the FIRST attempt the wait may end with the lock_timeout of the
--   caller - and that is NOT a close: the parent is only LOCKED by another
--   transaction (an ordinary edit of a draft load, for example).  The office
--   then saw a refusal that named a close that was never happening, and the
--   raw error of the lock - the SQLSTATE 55P03 - was swallowed.
--
-- WHAT THIS MIGRATION BRINGS
--
--   ONE branch of ONE handler: on the FIRST attempt the error of the lock is
--   re-raised UNCHANGED (the SQLSTATE 55P03 reaches the caller of the
--   milestone), and on the SECOND attempt the milestone gets the NEUTRAL
--   refusal of the locked parent:
--
--     refused: the load % is locked and may not carry a milestone
--
--   The wording is NEUTRAL on purpose: the parent is locked, and the
--   transaction that holds it is not necessarily closing it.
--
-- WHAT THIS MIGRATION DOES NOT BRING
--
--   * the order of the locks is not changed (the load first, the leg after
--     it - the order of the close of a load);
--   * the bounded retry of the deadlock is not changed: a deadlock on the
--     first attempt is still retried ONCE and a second deadlock still
--     propagates;
--   * the NOWAIT of the second attempt is not changed;
--   * no rule of the guard is dropped: the delete is still refused, the leg
--     of the milestone is still restored on an UPDATE BEFORE the parents are
--     looked up, the parent is still locked, the parent is still judged by
--     its status and the creator and the creation time still belong to the
--     server on an INSERT;
--   * no table, no data and no grant changes: the function is REPLACED and
--     the privilege of it is stated again.
-- ===========================================================================
begin;

-- ===========================================================================
-- 1 - THE GUARD OF THE MILESTONES, WITH THE LOCK OF THE FIRST ATTEMPT
--     LEFT ALONE
--
-- The body of the function is the body of the clean-up PR 2 - the same
-- function, the same retry and the same rules.  The ONE change is the
-- handler of the lock that is not available: the first attempt re-raises
-- the error of the lock and the second attempt refuses in the neutral
-- words of the locked parent.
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
  -- THE BOUNDED RETRY (the root cause of the clean-up PR 2): the block below
  -- runs in a subtransaction.  When the wait ends with a DEADLOCK, the
  -- subtransaction is rolled back, the failed lock attempt is released and
  -- the block is run ONE more time.  The retry is bounded: a SECOND
  -- deadlock is propagated to the caller.  The retry is on the MILESTONE
  -- side only - the close of the load is not touched.
  --
  -- THE RETRY MAY NOT WAIT AGAIN - and that is the second half of the root
  -- cause.  The close of the parent holds the row lock of the parent and
  -- WAITS for this transaction (the row lock of the leg of the client);
  -- this transaction waits for the row lock of the parent.  A second wait is
  -- therefore a SECOND deadlock - and the milestone side would lose it again
  -- (it is the side that has changed nothing).  So the retry asks for the
  -- lock of the parent WITHOUT waiting (NOWAIT):
  --
  --   * the parent is free: it is locked and judged by its status - the
  --     ordinary rules of the guard;
  --   * the parent is not free: another transaction holds it - the
  --     milestone may NOT be written under a parent that is held, and the
  --     caller gets the ordinary refusal of the locked parent.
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
        -- THE FIRST ATTEMPT IS NOT A CLOSE (the root cause of this migration):
        -- the wait of the first attempt ended with the error of the lock (the
        -- SQLSTATE 55P03) - the lock_timeout of the caller of the milestone or
        -- a lock that is simply held by another transaction.  The parent is
        -- NOT known to be closing, so the refusal of a close would be a lie:
        -- the error of the lock is re-raised UNCHANGED and the caller of the
        -- milestone sees the SQLSTATE 55P03.
        if v_attempt = 1 then
          raise;
        end if;
        -- THE SECOND ATTEMPT DOES NOT WAIT: the parent is HELD by another
        -- transaction and the milestone may not be written under it - the
        -- ordinary refusal of the locked parent, in the NEUTRAL words (the
        -- holder of the lock is not necessarily closing it).
        raise exception 'refused: the load % is locked and may not carry a milestone',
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
