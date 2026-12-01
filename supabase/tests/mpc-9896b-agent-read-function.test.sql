-- MPC-9896-B: public.mpt_agent_read is a fixed, read-only function that only service_role can call.
-- supabase/tests/run.sh has already applied the role migration and the function migration (twice) to the THROWAWAY database.
-- Any failed assertion aborts the run. Everything is rolled back.
begin;
do $$
declare n int; src text; m text[]; t text;
begin
  -- shape: STABLE, security definer, pinned search_path
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'mpt_agent_read' and p.provolatile = 's' and p.prosecdef
     and coalesce(p.proconfig, '{}') @> array['search_path=pg_catalog, pg_temp'];
  if n <> 1 then raise exception 'mpt_agent_read is not STABLE + SECURITY DEFINER + pinned search_path'; end if;

  -- who may execute it
  if has_function_privilege('anon', 'public.mpt_agent_read(text,integer)', 'execute') then raise exception 'anon can execute mpt_agent_read'; end if;
  if has_function_privilege('authenticated', 'public.mpt_agent_read(text,integer)', 'execute') then raise exception 'authenticated can execute mpt_agent_read'; end if;
  if not has_function_privilege('service_role', 'public.mpt_agent_read(text,integer)', 'execute') then raise exception 'service_role cannot execute mpt_agent_read'; end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where p.oid = 'public.mpt_agent_read(text,integer)'::regprocedure and a.grantee = 0) then raise exception 'PUBLIC can execute mpt_agent_read'; end if;

  -- the body: no verb that writes, and every relation it reads is one of the nine agent_readonly wrapper views
  select prosrc into src from pg_proc where oid = 'public.mpt_agent_read(text,integer)'::regprocedure;
  if src ~* '\m(insert|update|delete|truncate|drop|alter|grant|revoke|copy)\M' then raise exception 'body contains a write verb'; end if;
  for m in select regexp_matches(src, '\mfrom\s+([a-z0-9_\.]+)', 'gi') loop
    t := m[1];
    if t not like 'agent\_readonly.%' then raise exception 'body reads a relation outside agent_readonly: %', t; end if;
  end loop;
  select count(distinct m2[1]) into n from regexp_matches(src, '\mfrom\s+(agent_readonly\.[a-z0-9_]+)', 'gi') as m2;
  if n <> 9 then raise exception 'body should read exactly the nine wrapper views, found %', n; end if;

  -- fixtures the function must return (inserted as the test superuser)
  insert into public.metrics_daily (as_of, measure, value, status, note) values ('2099-01-01', 'M1', 7, 'ok', 'fixture'), ('2099-01-02', 'M1', 8, 'ok', 'fixture'), ('2099-01-03', 'M1', 9, 'ok', 'fixture');
  insert into public.learning_aggregate_daily (day, dimension, key, n) values ('2099-01-01', 'funnel_step', 'fixture_step', 3);
end $$;

-- as service_role (the secret key)
set local role service_role;
do $$
declare v text; r jsonb;
begin
  -- every one of the nine names returns a JSON array
  foreach v in array array['daily_metrics','weekly_metrics','metrics_daily','learning_aggregate_daily','scorecard_m1_weekly','scorecard_m2_weekly','scorecard_m3_monthly','scorecard_g_weekly','scorecard_deleted_scans_weekly'] loop
    r := public.mpt_agent_read(v);
    if jsonb_typeof(r) <> 'array' then raise exception '% did not return a JSON array', v; end if;
  end loop;

  -- fixtures come back, newest first
  r := public.mpt_agent_read('metrics_daily', 2);
  if jsonb_array_length(r) <> 2 then raise exception 'limit 2 returned % rows', jsonb_array_length(r); end if;
  if (r -> 0 ->> 'as_of') <> '2099-01-03' or (r -> 0 ->> 'value')::numeric <> 9 then raise exception 'metrics_daily is not newest-first: %', r -> 0; end if;
  r := public.mpt_agent_read('learning_aggregate_daily');
  if (r -> 0 ->> 'key') <> 'fixture_step' or (r -> 0 ->> 'n')::int <> 3 then raise exception 'learning_aggregate_daily fixture not returned first: %', r -> 0; end if;

  -- the limit is clamped: 0 and negative become 1, null and a huge value stay within 1..100
  if jsonb_array_length(public.mpt_agent_read('metrics_daily', 0)) <> 1 then raise exception 'limit 0 should clamp to 1'; end if;
  if jsonb_array_length(public.mpt_agent_read('metrics_daily', -5)) <> 1 then raise exception 'a negative limit should clamp to 1'; end if;
  if jsonb_array_length(public.mpt_agent_read('metrics_daily', null)) not between 3 and 30 then raise exception 'a null limit should use the default 30'; end if;
  if jsonb_array_length(public.mpt_agent_read('metrics_daily', 100000)) > 100 then raise exception 'limit is not capped at 100'; end if;

  -- nothing but the nine names is accepted: SQL, table names, view names, schema names, null
  foreach v in array array['select 1', 'public.users', 'users', 'mpt_daily_metrics', 'agent_readonly.metrics_daily', 'metrics_daily; drop table x', '', 'DAILY_METRICS'] loop
    begin
      perform public.mpt_agent_read(v);
      raise exception 'mpt_agent_read accepted "%"', v;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin perform public.mpt_agent_read(null); raise exception 'mpt_agent_read accepted null';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;

-- anon (publishable key) and authenticated (a signed-in user) are refused
set local role anon;
do $$ begin
  begin perform public.mpt_agent_read('daily_metrics'); raise exception 'anon called mpt_agent_read';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin perform public.mpt_agent_read('daily_metrics'); raise exception 'authenticated called mpt_agent_read';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- a read-only transaction can call it (this is how PostgREST runs a STABLE function)
rollback;
begin transaction read only;
set local role service_role;
do $$ begin
  if jsonb_typeof(public.mpt_agent_read('weekly_metrics')) <> 'array' then raise exception 'not callable in a read-only transaction'; end if;
end $$;
reset role;
rollback;
select 'OK mpc-9896b-agent-read-function' as result;
