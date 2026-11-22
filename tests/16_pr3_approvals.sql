-- plan: 17
-- tests/16_pr3_approvals.sql
--
-- P3-04: the approvals of the onboarding records.
--
-- PR3 REUSES the two approval kinds of PR1 - `transporter_approval` and
-- `payment_schedule_confirmation` - and adds NO new kind.  These assertions
-- prove that the reuse keeps every rule of PR1:
--
--   * the PREPARATION of a request approves nothing and confirms nothing;
--   * hermes may PREPARE a request but may not decide it and may not perform
--     the final step (Tommy's decision D1 - hermes gets no onboarding write
--     and no approval decision in this PR);
--   * the REQUESTER may not decide their own request and may not perform the
--     final step - the final step belongs to the DECIDER of the request;
--   * a different Management user decides and approves a transporter (the
--     positive control - that works today);
--   * a different Finance or Management user decides and confirms a payment
--     schedule (the positive control - that works today);
--   * a request is SINGLE USE - a consumed request never carries a second
--     approval;
--   * a BLANK payment schedule can not be confirmed (a NEW rule of PR3: the
--     confirmation requires a nonblank schedule);
--   * a DOCUMENT UPLOAD approves nothing - the onboarding documents are not
--     an approval.
--
-- House rules of this file (the house rules of tests/11_pr2_should_fixes.sql):
--   * every assertion decides on a STORED value, on a CATALOG fact or on a
--     REFUSAL - never on "no error" alone;
--   * a write that has to be refused may be refused with an error or it may be
--     ignored silently by the RLS - in both cases the STORED value decides;
--   * every row is made up.
--
-- The users (tests/seed.sql):
--   a0000000-0000-4000-8000-000000000001  finance
--   a0000000-0000-4000-8000-000000000002  administration
--   a0000000-0000-4000-8000-000000000004  management (user 1)
--   a0000000-0000-4000-8000-000000000005  management (user 2)
--   a0000000-0000-4000-8000-000000000006  hermes

begin;
\ir helpers.sql
\ir pr3_helpers.sql
\ir seed.sql

-- ---------------------------------------------------------------------------
-- the transporters of this file
--
--   e1000000-...-000000000001  the transporter of the approval (T1)
--   e1000000-...-000000000002  the transporter of the payment schedule (T2)
--   e1000000-...-000000000003  the transporter with a BLANK schedule (T3)
--   e1000000-...-000000000004  the transporter of the payment schedule (T4)
--   e1000000-...-000000000005  the transporter of the document upload (T5)
--
-- T5 is the FIXTURE of P3-04o and P3-04p: the upload of a document confirms
-- NOTHING, so the transporter of the upload has to be one whose payment
-- schedule was NEVER confirmed - T2 is confirmed by finance (P3-04j), T4 is
-- confirmed by management (P3-04l) and T3 can not be confirmed at all (its
-- schedule is blank).  With T4 the assertion of P3-04p found the confirmation
-- of P3-04l and not the effect of the upload.
do $$
begin
  perform tap.p3_try($s$
    insert into public.transporters (id, name, sage_code, sage_name, status, payment_schedule)
    values ('e1000000-0000-4000-8000-000000000001', 'Test Transporter P3 A', 'TR-P3-A',
            'Test Transporter P3 A', 'draft', '30 days after the invoice'),
           ('e1000000-0000-4000-8000-000000000002', 'Test Transporter P3 B', 'TR-P3-B',
            'Test Transporter P3 B', 'draft', '30 days after the invoice'),
           ('e1000000-0000-4000-8000-000000000003', 'Test Transporter P3 C', 'TR-P3-C',
            'Test Transporter P3 C', 'draft', '   '),
           ('e1000000-0000-4000-8000-000000000004', 'Test Transporter P3 D', 'TR-P3-D',
            'Test Transporter P3 D', 'draft', '30 days after the invoice'),
           ('e1000000-0000-4000-8000-000000000005', 'Test Transporter P3 E', 'TR-P3-E',
            'Test Transporter P3 E', 'draft', '30 days after the invoice')
    on conflict (id) do nothing;$s$);
end
$$;

-- ===========================================================================
-- P3-04a: the preparation of a transporter_approval request approves NOTHING
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_by   uuid;
    v_rstat text;
    v_rby  uuid;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000101'', ''transporter_approval'',
               ''e1000000-0000-4000-8000-000000000001'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    select status, approved_by into v_stat, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000001';

    if v_stat is distinct from 'draft' or v_by is not null then
      raise exception 'the transporter was approved by the preparation (status %, approver %)', v_stat, v_by;
    end if;

    select status, requested_by into v_rstat, v_rby
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000101';

    if v_rstat is distinct from 'pending' then
      raise exception 'the prepared request is % and not pending', v_rstat;
    end if;
    if v_rby is distinct from 'a0000000-0000-4000-8000-000000000004'::uuid then
      raise exception 'the requester of the prepared request is %', v_rby;
    end if;
  end $$;

  select true;$sql$,
  'P3-04a: the preparation of a transporter_approval request approves nothing (the transporter stays draft)');

-- ===========================================================================
-- P3-04b: the preparation of a payment_schedule_confirmation request confirms
--          NOTHING
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_cby  uuid;
    v_cat  timestamptz;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000102'', ''payment_schedule_confirmation'',
               ''e1000000-0000-4000-8000-000000000002'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at
      into v_cby, v_cat
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000002';

    if v_cby is not null or v_cat is not null then
      raise exception 'the schedule was confirmed by the preparation (confirmer %)', v_cby;
    end if;
  end $$;

  select true;$sql$,
  'P3-04b: the preparation of a payment_schedule_confirmation request confirms nothing');

-- ===========================================================================
-- P3-04c: HERMES may PREPARE a transporter_approval request
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err text;
    v_by  uuid;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000103'', ''transporter_approval'',
               ''e1000000-0000-4000-8000-000000000001'')');

    if v_err is not null then
      raise exception 'hermes may not prepare a request: %', v_err;
    end if;

    select requested_by into v_by
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000103';

    if v_by is distinct from 'a0000000-0000-4000-8000-000000000006'::uuid then
      raise exception 'the requester of the request of hermes is %', v_by;
    end if;
  end $$;

  select true;$sql$,
  'P3-04c: hermes may prepare a transporter_approval request (the request is stored)');

-- ===========================================================================
-- P3-04d: HERMES may NOT decide a request - the request stays pending
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000103''');

    select status into v_stat
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000103';

    if v_stat is distinct from 'pending' then
      raise exception 'hermes decided the request (the status is % now)', v_stat;
    end if;
  end $$;

  select true;$sql$,
  'P3-04d: hermes may not decide an approval request (the request stays pending)');

-- ===========================================================================
-- P3-04e: HERMES may NOT perform the final step - the transporter stays draft
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_by   uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.transporters set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000001''');

    select status, approved_by into v_stat, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000001';

    if v_stat is distinct from 'draft' or v_by is not null then
      raise exception 'hermes approved the transporter (status %, approver %)', v_stat, v_by;
    end if;
  end $$;

  select true;$sql$,
  'P3-04e: hermes may not perform the final step of an approval (the transporter stays draft)');

-- ===========================================================================
-- P3-04f: the REQUESTER may not decide their own request
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_by   uuid;
  begin
    -- management user 1 raises the request ...
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000104'', ''transporter_approval'',
               ''e1000000-0000-4000-8000-000000000001'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    -- ... and management user 1 tries to decide it
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000104''');

    select status, decided_by into v_stat, v_by
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000104';

    if v_stat is distinct from 'pending' or v_by is not null then
      raise exception 'the requester decided their own request (status %, decider %)', v_stat, v_by;
    end if;
  end $$;

  select true;$sql$,
  'P3-04f: the requester may not decide their own request (the request stays pending)');

-- ===========================================================================
-- P3-04g: ADMINISTRATION may not decide a transporter_approval request
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_stat text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000101''');

    select status into v_stat
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000101';

    if v_stat is distinct from 'pending' then
      raise exception 'administration decided the request (the status is % now)', v_stat;
    end if;
  end $$;

  select true;$sql$,
  'P3-04g: administration may not decide a transporter_approval request (the request stays pending)');

-- ===========================================================================
-- P3-04h: the POSITIVE CONTROL - a DIFFERENT management user decides and
--          performs the final step: the transporter is approved and the
--          request is consumed
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err    text;
    v_stat   text;
    v_by     uuid;
    v_at     timestamptz;
    v_rstat  text;
    v_cons   timestamptz;
  begin
    -- management user 1 raises the request
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000105'', ''transporter_approval'',
               ''e1000000-0000-4000-8000-000000000001'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    -- management user 2 decides it
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000105''');

    if v_err is not null then
      raise exception 'the decision of management user 2 was refused: %', v_err;
    end if;

    -- management user 2 performs the final step
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000001''');

    if v_err is not null then
      raise exception 'the final step of management user 2 was refused: %', v_err;
    end if;

    select status, approved_by, approved_at into v_stat, v_by, v_at
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000001';

    if v_stat is distinct from 'approved' then
      raise exception 'the transporter is % and not approved', v_stat;
    end if;
    if v_by is distinct from 'a0000000-0000-4000-8000-000000000005'::uuid then
      raise exception 'the approver is % and not management user 2', v_by;
    end if;
    if v_at is null then
      raise exception 'the approval has no time';
    end if;

    select status, consumed_at into v_rstat, v_cons
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000105';

    if v_rstat is distinct from 'approved' or v_cons is null then
      raise exception 'the request is not consumed (status %, consumed %)', v_rstat, v_cons;
    end if;
  end $$;

  select true;$sql$,
  'P3-04h: the positive control - a different management user decides and approves (the transporter is approved and the request is consumed)');

-- ===========================================================================
-- P3-04i: the final step belongs to the DECIDER - the requester may not
--          perform it, even when somebody else decided the request
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_by   uuid;
  begin
    -- management user 1 raises the request, management user 2 decides it
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000106'', ''transporter_approval'',
               ''e1000000-0000-4000-8000-000000000002'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000106''');

    -- management user 1 (the REQUESTER) tries to perform the final step
    perform tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'update public.transporters set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000002''');

    select status, approved_by into v_stat, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000002';

    if v_stat is distinct from 'draft' or v_by is not null then
      raise exception 'the requester performed the final step (status %, approver %)', v_stat, v_by;
    end if;
  end $$;

  select true;$sql$,
  'P3-04i: the final step belongs to the decider - the requester may not approve the transporter');

-- ===========================================================================
-- P3-04j: a request is SINGLE USE - a consumed request never carries a
--          second approval
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_stat text;
    v_by   uuid;
    v_cons timestamptz;
  begin
    -- the transporter of P3-04h is put back to draft (the approver is cleared)
    perform tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''draft''
        where id = ''e1000000-0000-4000-8000-000000000001''');

    -- the request of P3-04h is consumed - it can not carry a second approval
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000001''');

    select status, approved_by into v_stat, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000001';

    if v_stat is distinct from 'draft' or v_by is not null then
      raise exception 'the consumed request carried a second approval (status %, approver %)', v_stat, v_by;
    end if;

    select consumed_at into v_cons
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000105';

    if v_cons is null then
      raise exception 'the request is not consumed any more';
    end if;
  end $$;

  select true;$sql$,
  'P3-04j: a request is single use - a consumed request never carries a second approval');

-- ===========================================================================
-- P3-04k: the POSITIVE CONTROL - a different FINANCE user decides and
--          confirms the payment schedule
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_cby  uuid;
    v_cat  timestamptz;
    v_cons timestamptz;
  begin
    -- administration raises the request for the payment schedule
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000107'', ''payment_schedule_confirmation'',
               ''e1000000-0000-4000-8000-000000000002'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    -- finance decides it
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000107''');

    if v_err is not null then
      raise exception 'the decision of finance was refused: %', v_err;
    end if;

    -- finance performs the final step
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000001',
      'update public.transporters set payment_schedule_confirmed_by = auth.uid()
        where id = ''e1000000-0000-4000-8000-000000000002''');

    if v_err is not null then
      raise exception 'the confirmation by finance was refused: %', v_err;
    end if;

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at into v_cby, v_cat
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000002';

    if v_cby is distinct from 'a0000000-0000-4000-8000-000000000001'::uuid then
      raise exception 'the confirmer is % and not the finance user', v_cby;
    end if;
    if v_cat is null then
      raise exception 'the confirmation has no time';
    end if;

    select consumed_at into v_cons
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000107';

    if v_cons is null then
      raise exception 'the request of the confirmation is not consumed';
    end if;
  end $$;

  select true;$sql$,
  'P3-04k: the positive control - a different finance user decides and confirms the payment schedule');

-- ===========================================================================
-- P3-04l: the POSITIVE CONTROL - a different MANAGEMENT user decides and
--          confirms the payment schedule
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_cby  uuid;
    v_cat  timestamptz;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000108'', ''payment_schedule_confirmation'',
               ''e1000000-0000-4000-8000-000000000004'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000108''');

    if v_err is not null then
      raise exception 'the decision of management user 2 was refused: %', v_err;
    end if;

    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set payment_schedule_confirmed_by = auth.uid()
        where id = ''e1000000-0000-4000-8000-000000000004''');

    if v_err is not null then
      raise exception 'the confirmation by management was refused: %', v_err;
    end if;

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at into v_cby, v_cat
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000004';

    if v_cby is distinct from 'a0000000-0000-4000-8000-000000000005'::uuid then
      raise exception 'the confirmer is % and not management user 2', v_cby;
    end if;
    if v_cat is null then
      raise exception 'the confirmation has no time';
    end if;
  end $$;

  select true;$sql$,
  'P3-04l: the positive control - a different management user decides and confirms the payment schedule');

-- ===========================================================================
-- P3-04m: HERMES may not decide a payment_schedule_confirmation request
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_stat text;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000006',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000107''');

    select status into v_stat
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000107';

    if v_stat is distinct from 'approved' then
      raise exception 'hermes changed the request of the confirmation (the status is % now)', v_stat;
    end if;
  end $$;

  select true;$sql$,
  'P3-04m: hermes may not decide a payment_schedule_confirmation request');

-- ===========================================================================
-- P3-04n: a BLANK payment schedule MEANS a MISSING one
--
-- The rule of PR3 (a blank schedule can not be confirmed) is REVERSED by the
-- decision of Dennis and Herman of 22 Nov 13:03 SAST: a schedule is an
-- ESTIMATE and it may change, so a missing schedule is allowed - and a blank
-- schedule means a missing one.  The server stores the blank schedule as
-- NULL and the confirmation of it succeeds.
--
-- The assertion is STRONGER than the old one: it proves that the schedule
-- that is stored is MISSING, that the confirmation is stored and that the
-- request is consumed.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err   text;
    v_sched text;
    v_cby   uuid;
    v_cat   timestamptz;
    v_cons  timestamptz;
  begin
    -- the schedule that is stored is MISSING (the blank was normalised)
    select payment_schedule into v_sched
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000003';

    if v_sched is not null then
      raise exception 'the BLANK payment schedule was stored as % (it has to be MISSING)', v_sched;
    end if;

    -- management user 1 raises the request, management user 2 decides it
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000004',
      'insert into public.approval_requests (id, operation, target_id)
       values (''e1000000-0000-4000-8000-000000000109'', ''payment_schedule_confirmation'',
               ''e1000000-0000-4000-8000-000000000003'')');

    if v_err is not null then
      raise exception 'the preparation of the request was refused: %', v_err;
    end if;

    perform tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.approval_requests set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000109''');

    -- the confirmation of the MISSING schedule
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set payment_schedule_confirmed_by = auth.uid()
        where id = ''e1000000-0000-4000-8000-000000000003''');

    if v_err is not null then
      raise exception 'the confirmation of the MISSING schedule was refused: %', v_err;
    end if;

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at into v_cby, v_cat
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000003';

    if v_cby is null or v_cat is null then
      raise exception 'the confirmation of the MISSING schedule was not stored';
    end if;

    select consumed_at into v_cons
      from public.approval_requests
     where id = 'e1000000-0000-4000-8000-000000000109';

    if v_cons is null then
      raise exception 'the confirmation of the MISSING schedule did not consume the request';
    end if;
  end $$;

  select true;$sql$,
  'P3-04n: a blank payment schedule means a MISSING one (it is stored as NULL and it may be confirmed)');

-- ===========================================================================
-- P3-04o: a DOCUMENT UPLOAD approves nothing - the onboarding documents are
--          not an approval
--
--          This is RED today: the table compliance_documents does not exist
--          yet, so the document is not stored either.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_err  text;
    v_n    bigint;
    v_stat text;
    v_by   uuid;
  begin
    v_err := tap.p3_run('a0000000-0000-4000-8000-000000000002',
      'insert into public.compliance_documents
         (id, transporter_id, document_type, object_name, original_filename)
       values (''e1000000-0000-4000-8000-000000000201'',
               ''e1000000-0000-4000-8000-000000000005'',
               ''GIT_POLICY'',
               ''transporters/e1000000-0000-4000-8000-000000000005/compliance/e1000000-0000-4000-8000-000000000201'',
               ''policy.pdf'')');

    select count(*) into v_n
      from public.compliance_documents
     where id = 'e1000000-0000-4000-8000-000000000201';

    if v_n <> 1 then
      raise exception 'the compliance document was not stored (% rows, the error was %)', v_n, coalesce(v_err, 'none');
    end if;

    select status, approved_by into v_stat, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000005';

    if v_stat is distinct from 'draft' or v_by is not null then
      raise exception 'the upload of the document approved the transporter (status %, approver %)', v_stat, v_by;
    end if;
  end $$;

  select true;$sql$,
  'P3-04o: the upload of a compliance document does not approve a transporter (the document is stored and the transporter stays draft)');

-- ===========================================================================
-- P3-04p: a DOCUMENT UPLOAD confirms nothing either
--
-- The transporter of the upload is T5 (see the fixtures of this file): its
-- payment schedule was NEVER confirmed, so the assertion proves that the
-- upload confirmed nothing.  With T4 the assertion found the confirmation of
-- the positive control P3-04l and not the effect of the upload.
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_n    bigint;
    v_cby  uuid;
    v_cat  timestamptz;
  begin
    select count(*) into v_n
      from public.compliance_documents
     where id = 'e1000000-0000-4000-8000-000000000201';

    if v_n <> 1 then
      raise exception 'the compliance document was not stored (% rows)', v_n;
    end if;

    select payment_schedule_confirmed_by, payment_schedule_confirmed_at into v_cby, v_cat
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000005';

    if v_cby is not null or v_cat is not null then
      raise exception 'the upload of the document confirmed the payment schedule (confirmer %)', v_cby;
    end if;
  end $$;

  select true;$sql$,
  'P3-04p: the upload of a compliance document does not confirm a payment schedule');

-- ===========================================================================
-- P3-04q: an approval request of ANOTHER transporter does not approve this
--          one
-- ===========================================================================
select tap.is_true($sql$
  do $$
  declare
    v_stat text;
    v_by   uuid;
  begin
    perform tap.p3_run('a0000000-0000-4000-8000-000000000005',
      'update public.transporters set status = ''approved''
        where id = ''e1000000-0000-4000-8000-000000000003''');

    select status, approved_by into v_stat, v_by
      from public.transporters
     where id = 'e1000000-0000-4000-8000-000000000003';

    if v_stat is distinct from 'draft' or v_by is not null then
      raise exception 'the transporter was approved with the request of another transporter (status %, approver %)',
        v_stat, v_by;
    end if;
  end $$;

  select true;$sql$,
  'P3-04q: an approval request of another transporter does not approve this one');

rollback;
