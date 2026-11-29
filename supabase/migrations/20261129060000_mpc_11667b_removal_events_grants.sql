-- MPC-11667b: tighten the privileges on public.removal_events. Idempotent. Changes no data and no other object.
--
-- Why: 20261129040000_mpc_11667_removal_engine_schema.sql meant removal_events to be append-only for service_role (SELECT, INSERT) and ended with
-- "grant select, insert". On live, the default ACL of tables created by postgres already gives service_role every privilege (arwdDxtm), and a GRANT
-- only adds, so service_role also held UPDATE, DELETE, TRUNCATE and TRIGGER. The two triggers (removal_events_no_change, removal_events_no_truncate)
-- still refuse update, delete and truncate, but a role holding TRIGGER could drop or disable them. This takes the extra privileges away so the
-- grants and the triggers both enforce append-only. Found on live by a SELECT-only check after the first migration was applied (2026-11-29).
--
-- ROLLBACK (not wanted; shown for completeness): grant all on table public.removal_events to service_role;

revoke all on table public.removal_events from service_role;
grant select, insert on table public.removal_events to service_role;
