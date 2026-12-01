-- MPC-9896-B (2026-11-30, Chris: "use the API keys", Y): the myprivacytool agent reads the nine NON-PERSONAL aggregate views through ONE
-- fixed, read-only function that only the project's secret (service-role) key can call, instead of through the dedicated login role.
--
-- WHAT THIS ADDS (nothing else changes; idempotent, safe to re-run):
--   * public.mpt_agent_read(p_query text, p_limit integer default 30) returns jsonb
--       - STABLE (it cannot write; PostgREST runs a STABLE function in a read-only transaction) and SECURITY DEFINER with a pinned search_path.
--       - p_query is one of nine fixed names; anything else raises. The view and the ordering column for each name are constants in the body,
--         never built from caller text. p_limit is clamped to 1..100.
--       - it reads ONLY the nine agent_readonly.* wrapper views from the MPC-9896-B role migration (which themselves read the aggregate
--         objects through security-definer source functions). No personal-data table is named anywhere in the body.
--   * EXECUTE is revoked from PUBLIC, anon and authenticated and granted to service_role only. The publishable key (which ships in browser
--     bundles) therefore gets "permission denied"; only the server-side secret key held by the agent router can call it.
--
-- The role mpt_agent_readonly and schema agent_readonly from 20261128051500 stay as they are (the function reads that schema; the role is
-- now unused and has no password). This file is NOT applied by merging: it is applied only by the manual deploy workflow, after a dry run.
-- Rollback: drop function public.mpt_agent_read(text, integer);

create or replace function public.mpt_agent_read(p_query text, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  r jsonb;
begin
  if p_query = 'daily_metrics' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_daily_metrics order by day desc limit lim) t;
  elsif p_query = 'weekly_metrics' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_weekly_metrics order by week_of desc limit lim) t;
  elsif p_query = 'metrics_daily' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.metrics_daily order by as_of desc limit lim) t;
  elsif p_query = 'learning_aggregate_daily' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.learning_aggregate_daily order by day desc limit lim) t;
  elsif p_query = 'scorecard_m1_weekly' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_scorecard_m1_weekly order by week_of desc limit lim) t;
  elsif p_query = 'scorecard_m2_weekly' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_scorecard_m2_weekly order by week_of desc limit lim) t;
  elsif p_query = 'scorecard_m3_monthly' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_scorecard_m3_monthly order by month_of desc limit lim) t;
  elsif p_query = 'scorecard_g_weekly' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_scorecard_g_weekly order by week_of desc limit lim) t;
  elsif p_query = 'scorecard_deleted_scans_weekly' then
    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into r from (select * from agent_readonly.mpt_scorecard_deleted_scans_weekly order by week_of_deletion desc limit lim) t;
  else
    raise exception 'mpt_agent_read: "%" is not an allowed query', p_query using errcode = '22023';
  end if;
  return r;
end
$fn$;

revoke all on function public.mpt_agent_read(text, integer) from public, anon, authenticated;
grant execute on function public.mpt_agent_read(text, integer) to service_role;

comment on function public.mpt_agent_read(text, integer) is
  'MPC-9896-B: read-only, fixed-query access to the nine non-personal aggregate views for the myprivacytool agent. service_role only.';
