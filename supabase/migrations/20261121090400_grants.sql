-- ---------------------------------------------------------------------------
-- 20261121090400_grants.sql
--
-- PR1 - the explicit grants (ADDENDUM, Dennis 18:12).
--
-- The real Supabase project has "auto-grant API access to new tables" OFF and
-- "auto-enable RLS" ON, so:
--
--   * every privilege that the application needs is granted EXPLICITLY to
--     `authenticated` (hermes is an `authenticated` login with the app role
--     hermes - the RLS and the triggers restrict it);
--   * `anon` gets NOTHING - every table, view, sequence and function of the
--     schema public is taken away from anon AND from PUBLIC;
--   * the default privileges of the schema public are taken away as well, so
--     that a table that is created later is not handed to anon by accident;
--   * the functions of the schema private and the trigger functions are not
--     executable by anon and not by PUBLIC.
-- ---------------------------------------------------------------------------
begin;

-- ===========================================================================
-- take everything away first
-- ===========================================================================
revoke all on all tables    in schema public from anon;
revoke all on all tables    in schema public from public;
revoke all on all sequences in schema public from anon;
revoke all on all sequences in schema public from public;
revoke all on all functions in schema public from anon;
revoke all on all functions in schema public from public;

-- the stock Supabase default privileges handed EVERYTHING to authenticated as
-- well - including DELETE.  They are taken away first, so that only the
-- privileges below are left.
revoke all on all tables    in schema public from authenticated;
revoke all on all sequences in schema public from authenticated;
revoke all on all functions in schema public from authenticated;

revoke all on all tables    in schema private from anon;
revoke all on all tables    in schema private from public;
revoke all on all tables    in schema private from authenticated;
revoke all on all sequences in schema private from anon;
revoke all on all sequences in schema private from public;
revoke all on all sequences in schema private from authenticated;
revoke all on all functions in schema private from anon;
revoke all on all functions in schema private from public;
revoke all on all functions in schema private from authenticated;

-- anon does not even reach the schemas
revoke all on schema public  from anon;
revoke all on schema private from anon;

-- ===========================================================================
-- and then grant exactly what the application needs
-- ===========================================================================
grant usage on schema public  to authenticated;
grant usage on schema private to authenticated;

-- every application table may be read, the rows are then filtered by the RLS
grant select on
    public.app_users,
    public.customers,
    public.transporters,
    public.transporter_vehicles,
    public.loads,
    public.legs,
    public.leg_financials,
    public.approval_requests,
    public.git_overrides,
    public.audit_log,
    public.leg_margins
  to authenticated;

-- the writes, exactly as the access matrix says
grant insert, update on public.app_users to authenticated;
grant insert, update on public.customers,
                        public.transporters,
                        public.transporter_vehicles to authenticated;
grant insert, update on public.loads,
                        public.legs to authenticated;
grant insert, update on public.leg_financials to authenticated;
grant insert, update on public.approval_requests to authenticated;
grant insert on public.git_overrides to authenticated;

-- the audit trail is read only - it is written by the triggers
-- (there is no INSERT, UPDATE or DELETE grant for anybody)

-- the one function the application may call
grant execute on function private.current_app_role() to authenticated;

-- ===========================================================================
-- the default privileges - the stock Supabase grants are taken away again
-- ===========================================================================
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on tables    from public;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on sequences from public;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public revoke all on functions from public;
alter default privileges in schema public revoke all on types     from anon;
alter default privileges in schema public revoke all on types     from public;

commit;
