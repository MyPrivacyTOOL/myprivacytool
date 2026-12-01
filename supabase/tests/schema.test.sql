-- MPC-7300: schema integration assertions. Every check RAISES on failure (psql runs with ON_ERROR_STOP=1) and
-- the whole file rolls back, leaving the throwaway database clean. Covers the tables the Workers write:
--   mpt-leads -> mpt_user_engagement, mpt_score_baselines; scan-report -> users/scans/signals/...;
--   github-channel -> channel_tokens.
begin;

create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
  $$ begin if cond is distinct from true then raise exception 'ASSERTION FAILED: %', msg; end if; end $$;
-- Runs a statement as a given role and reports the SQLSTATE class it raised ('' = succeeded).
create or replace function pg_temp.try_as(role_name text, stmt text) returns text language plpgsql as
  $$ begin
       execute format('set local role %I', role_name);
       begin execute stmt; exception when others then reset role; return sqlstate; end;
       reset role; return '';
     end $$;

-- ===== every service-only table is closed to anon and authenticated, open to service_role ==========
do $$
declare t text;
begin
  foreach t in array array['mpt_api_rate_limits','mpt_channel_metrics','mpt_score_baselines','users','scans','signals',
                           'hexagon_scores','removal_tasks','leads','channel_tokens'] loop
    perform pg_temp.assert(pg_temp.try_as('anon', format('select 1 from public.%I', t)) = '42501', t || ': anon must be denied');
    perform pg_temp.assert(pg_temp.try_as('authenticated', format('select 1 from public.%I', t)) = '42501', t || ': authenticated must be denied');
    perform pg_temp.assert(pg_temp.try_as('service_role', format('select 1 from public.%I', t)) = '', t || ': service_role must read');
    perform pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ': RLS must be enabled and forced');
  end loop;
end $$;

-- ===== mpt-leads: engagement row exactly as the Worker writes it ================================
select pg_temp.assert(pg_temp.try_as('service_role',
  $$insert into public.mpt_user_engagement (session_id, full_scan_completed) values (gen_random_uuid()::text, true)$$) = '',
  'Worker engagement insert (no user_id, text session_id) must succeed');
select pg_temp.assert(pg_temp.try_as('anon',
  $$insert into public.mpt_user_engagement (session_id) values ('x')$$) = '42501', 'anon must not insert engagement');
select pg_temp.assert(pg_temp.try_as('authenticated',
  $$insert into public.mpt_user_engagement (session_id) values ('x')$$) = '42501', 'authenticated must not insert engagement');

-- an authenticated user never sees ownerless (channel-session) rows
set local role service_role;
insert into public.mpt_user_engagement (session_id) values ('ownerless');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}', true);
select pg_temp.assert((select count(*) from public.mpt_user_engagement) = 0, 'ownerless engagement rows are invisible to users');
reset role;

-- ===== mpt-leads: baseline "first scan wins" contract ===========================================
set local role service_role;
insert into public.mpt_score_baselines (email_hash, overall_score, category_scores)
  values (repeat('a', 64), 40, '{"fingerprint":50}');
-- the Worker POSTs with Prefer: resolution=ignore-duplicates  ==  ON CONFLICT DO NOTHING (no target: the unique key is now (email_hash, score_version), MPC-7471-F4)
insert into public.mpt_score_baselines (email_hash, overall_score) values (repeat('a', 64), 99) on conflict do nothing;
select pg_temp.assert((select overall_score from public.mpt_score_baselines where email_hash = repeat('a', 64)) = 40, 'first baseline must win');
select pg_temp.assert((select count(*) from public.mpt_score_baselines) = 1, 'one baseline per email hash');
reset role;
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_score_baselines (email_hash, overall_score) values ('NOT-A-HASH', 1)$$) = '23514', 'email_hash must be 64 hex chars');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_score_baselines (email_hash, overall_score) values (repeat('b', 64), 101)$$) = '23514', 'overall_score must be 0..100');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_score_baselines (email_hash, overall_score) values (repeat('A', 64), 1)$$) = '23514', 'email_hash must be lower-case hex');

-- ===== scan-report pipeline: constraints, cascade, dedupe ======================================
set local role service_role;
insert into public.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'Dedupe@Example.com');
reset role;
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.users (email) values ('dedupe@example.COM')$$) = '23505', 'users.email is unique case-insensitively');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.users (email, tier) values ('t@x.co', 'platinum')$$) = '23514', 'users.tier is constrained');

set local role service_role;
insert into public.scans (id, user_id, email_scanned) values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'dedupe@example.com');
insert into public.signals (id, scan_id, category, signal_type, severity, data_source)
  values ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'broker', 'listing', 'high', 'spokeo');
insert into public.hexagon_scores (scan_id, category, score, risk_multiplier, color) values ('22222222-2222-2222-2222-222222222222', 'broker', 70, 1.5, 'ff0000');
insert into public.removal_tasks (user_id, signal_id, broker_name) values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'Spokeo');
select pg_temp.assert((select report_status from public.scans) = 'pending', 'new scans start as report_status=pending');
select pg_temp.assert((select report_due_at - created_at from public.scans) = interval '48 hours', 'report is due 48 hours after the scan');
reset role;
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.scans (user_id, email_scanned, privacy_score) values ('11111111-1111-1111-1111-111111111111', 'a@b.co', 101)$$) = '23514', 'privacy_score is 0..100');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.scans (user_id, email_scanned, report_status) values ('11111111-1111-1111-1111-111111111111', 'a@b.co', 'done')$$) = '23514', 'report_status is constrained');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.signals (scan_id, category, signal_type, severity, data_source) values ('22222222-2222-2222-2222-222222222222', 'bogus', 't', 'low', 's')$$) = '23514', 'signal category is constrained');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.hexagon_scores (scan_id, category, risk_multiplier, color) values ('22222222-2222-2222-2222-222222222222', 'broker', 1.0, '00ff00')$$) = '23505', 'one hexagon score per scan+category');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.scans (user_id, email_scanned) values (gen_random_uuid(), 'a@b.co')$$) = '23503', 'scans require an existing user');

-- deleting a user cascades through scans -> signals -> hexagon_scores/removal_tasks (data-deletion requests)
set local role service_role;
delete from public.users where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.assert((select count(*) from public.scans) = 0 and (select count(*) from public.signals) = 0
  and (select count(*) from public.hexagon_scores) = 0 and (select count(*) from public.removal_tasks) = 0, 'user deletion cascades to all scan data');
reset role;

-- ===== github-channel: channel_tokens after the worker-columns migration =========================
select pg_temp.assert((select column_default from information_schema.columns where table_name = 'channel_tokens' and column_name = 'key_version') = '1', 'key_version defaults to 1');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc) values ('u1', 'github', 'v2.abc')$$) = '', 'rotated-key ciphertext (v2.) is accepted');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc) values ('u2', 'github', 'plaintext-token')$$) = '23514', 'plaintext tokens are rejected');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc, refresh_token_enc) values ('u3', 'github', 'v1.a', 'raw')$$) = '23514', 'plaintext refresh tokens are rejected');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc) values ('u1', 'github', 'v1.dup')$$) = '23505', '(user_id, provider) is unique');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc, key_version) values ('u4', 'github', 'v1.a', 0)$$) = '23514', 'key_version must be >= 1');
-- MPC-10833: consented_at (re-consent after 90 days)
select pg_temp.assert((select is_nullable from information_schema.columns where table_name = 'channel_tokens' and column_name = 'consented_at') = 'NO', 'consented_at is NOT NULL');
select pg_temp.assert((select count(*) from public.channel_tokens where consented_at is null) = 0, 'every channel_tokens row has a consent date');
select pg_temp.assert((select consented_at = created_at from public.channel_tokens where user_id = 'u1' and provider = 'github'), 'a row inserted without consented_at gets the default (now(), same transaction time as created_at)');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc, consented_at) values ('u5', 'github', 'v1.a', now() - interval '100 days')$$) = '', 'an explicit consent date is accepted');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_tokens (user_id, provider, access_token_enc, consented_at) values ('u6', 'github', 'v1.a', null)$$) = '23502', 'a null consent date is rejected');
-- a token refresh upsert that omits consented_at keeps the stored date (PostgREST merge-duplicates sends only the columns in the payload)
insert into public.channel_tokens (user_id, provider, access_token_enc, consented_at) values ('u7', 'github', 'v1.a', '2026-08-01T00:00:00Z');
insert into public.channel_tokens (user_id, provider, access_token_enc, updated_at) values ('u7', 'github', 'v1.b', now())
  on conflict (user_id, provider) do update set access_token_enc = excluded.access_token_enc, updated_at = excluded.updated_at;
select pg_temp.assert((select consented_at = '2026-08-01T00:00:00Z' and access_token_enc = 'v1.b' from public.channel_tokens where user_id = 'u7'), 'a refresh upsert keeps consented_at');

-- ===== oauth-poc: public.mpt_find_auth_user_by_email (MPC-6971) ===================================
-- Matches case-insensitively, only CONFIRMED and NOT-deleted users, and is callable by service_role only.
insert into auth.users (id, email, email_confirmed_at, deleted_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'Confirmed@Example.com', now(), null),
  ('00000000-0000-0000-0000-0000000000a2', 'unconfirmed@example.com', null, null),
  ('00000000-0000-0000-0000-0000000000a3', 'deleted@example.com', now(), now());
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_find_auth_user_by_email('x@example.com')$$) = '', 'service_role can call the lookup');
set local role service_role;
select pg_temp.assert(public.mpt_find_auth_user_by_email('confirmed@example.COM') = '00000000-0000-0000-0000-0000000000a1', 'lookup is case-insensitive and finds the confirmed user');
select pg_temp.assert(public.mpt_find_auth_user_by_email('unconfirmed@example.com') is null, 'an unconfirmed email is not linkable');
select pg_temp.assert(public.mpt_find_auth_user_by_email('deleted@example.com') is null, 'a deleted user is not linkable');
select pg_temp.assert(public.mpt_find_auth_user_by_email('nobody@example.com') is null, 'an unknown email returns NULL');
reset role;
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_find_auth_user_by_email('confirmed@example.com')$$) = '42501', 'anon cannot call the lookup');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_find_auth_user_by_email('confirmed@example.com')$$) = '42501', 'authenticated cannot call the lookup');

-- ===== MPC-7508: subscribers (public newsletter signup), indexes, updated_at, default privileges =========
select pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = 'public.subscribers'::regclass), 'subscribers: RLS enabled and forced');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.subscribers (email, consent_given_at, consent_source) values ('a@example.com', now(), 'newsletter_page')$$) = '', 'anon can sign up with the Newsletter payload');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.subscribers (email, consent_given_at, consent_source) values ('a@example.com', now(), 'newsletter_page')$$) = '23505', 'duplicate signup is a unique violation (page treats it as success)');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.subscribers (email) values ('not-an-email')$$) = '42501', 'anon: malformed email rejected by policy');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.subscribers (email) values (repeat('a', 300) || '@example.com')$$) = '42501', 'anon: oversized email rejected by policy');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.subscribers (email, risk_score) values ('b@example.com', 1)$$) = '42501', 'anon cannot set server-owned columns');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.subscribers (email, ip_address) values ('b@example.com', '1.2.3.4')$$) = '42501', 'anon cannot set ip_address');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.subscribers$$) = '42501', 'anon cannot read subscribers');
select pg_temp.assert(pg_temp.try_as('anon', $$update public.subscribers set email = 'x@example.com'$$) = '42501', 'anon cannot update subscribers');
select pg_temp.assert(pg_temp.try_as('anon', $$delete from public.subscribers$$) = '42501', 'anon cannot delete subscribers');
select pg_temp.assert(pg_temp.try_as('anon', $$truncate public.subscribers$$) = '42501', 'anon cannot truncate subscribers');
select pg_temp.assert(pg_temp.try_as('authenticated', $$insert into public.subscribers (email) values ('c@example.com')$$) = '42501', 'authenticated cannot write subscribers');
select pg_temp.assert(pg_temp.try_as('service_role', $$select 1 from public.subscribers$$) = '', 'service_role reads subscribers');
select pg_temp.assert(to_regclass('public.subscribers_email_idx') is null, 'redundant subscribers_email_idx is gone');
select pg_temp.assert(to_regclass('public.leads_user_id_idx') is not null and to_regclass('public.removal_tasks_signal_id_idx') is not null, 'FK covering indexes exist');

-- updated_at is maintained on update
insert into public.users (id, email, updated_at) values ('00000000-0000-0000-0000-0000000000b1', 'upd@example.com', now() - interval '1 day');
update public.users set tier = 'basic' where id = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.assert((select updated_at > now() - interval '1 minute' from public.users where id = '00000000-0000-0000-0000-0000000000b1'), 'users.updated_at is bumped on update');

-- a table created later is not exposed to anon/authenticated by default
create table public.mpc7508_probe (id int);
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.mpc7508_probe$$) = '42501', 'new tables are not granted to anon by default');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.mpc7508_probe$$) = '42501', 'new tables are not granted to authenticated by default');

-- ===== CK-006: OSINT + Progressive Trust tables and leads columns ==========================================
do $$
declare t text;
begin
  foreach t in array array['osint_results','conversation_states','channel_preferences','translation_queue'] loop
    perform pg_temp.assert(to_regclass('public.' || t) is not null, t || ': table exists');
    perform pg_temp.assert(pg_temp.try_as('anon', format('select 1 from public.%I', t)) = '42501', t || ': anon must be denied');
    perform pg_temp.assert(pg_temp.try_as('authenticated', format('select 1 from public.%I', t)) = '42501', t || ': authenticated must be denied');
    perform pg_temp.assert(pg_temp.try_as('service_role', format('select 1 from public.%I', t)) = '', t || ': service_role must read');
    perform pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ': RLS must be enabled and forced');
  end loop;
end $$;
select pg_temp.assert((select count(*) = 4 from information_schema.columns where table_schema = 'public' and table_name = 'leads'
  and column_name in ('phone_number','whatsapp_opt_in','locale_code','confidence_score')), 'leads has the four CK-006 columns');

insert into public.leads (id, email, phone_number, locale_code, confidence_score)
  values ('00000000-0000-0000-0000-0000000000c1', 'ck006@example.com', '+15551234567', 'pt-BR', 0.85);
select pg_temp.assert((select whatsapp_opt_in = false from public.leads where id = '00000000-0000-0000-0000-0000000000c1'), 'leads.whatsapp_opt_in defaults to false');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.leads set phone_number = '5551234' where email = 'ck006@example.com'$$) = '23514', 'leads: non-E.164 phone rejected');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.leads set confidence_score = 1.5 where email = 'ck006@example.com'$$) in ('23514','22003'), 'leads: confidence_score > 1 rejected');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.leads set locale_code = 'not a locale' where email = 'ck006@example.com'$$) = '23514', 'leads: bad locale_code rejected');

insert into public.osint_results (lead_id, source, query_type) values ('00000000-0000-0000-0000-0000000000c1', 'test', 'email');
insert into public.conversation_states (lead_id, channel) values ('00000000-0000-0000-0000-0000000000c1', 'whatsapp');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.conversation_states (lead_id, channel) values ('00000000-0000-0000-0000-0000000000c1', 'whatsapp')$$) = '23505', 'conversation_states: one row per lead per channel');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.conversation_states (lead_id, channel) values ('00000000-0000-0000-0000-0000000000c1', 'fax')$$) = '23514', 'conversation_states: unknown channel rejected');
insert into public.channel_preferences (lead_id, channel, is_preferred) values ('00000000-0000-0000-0000-0000000000c1', 'whatsapp', true);
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.channel_preferences (lead_id, channel, is_preferred) values ('00000000-0000-0000-0000-0000000000c1', 'sms', true)$$) = '23505', 'channel_preferences: only one preferred channel per lead');
insert into public.translation_queue (lead_id, source_text, source_locale, target_locale) values ('00000000-0000-0000-0000-0000000000c1', 'hello', 'en', 'pt-BR');
select pg_temp.assert((select status = 'pending' from public.translation_queue limit 1), 'translation_queue: new jobs start pending');
update public.conversation_states set updated_at = now() - interval '1 day';
update public.conversation_states set state = 'engaged';
select pg_temp.assert((select updated_at > now() - interval '1 minute' from public.conversation_states limit 1), 'conversation_states.updated_at is bumped on update');
delete from public.leads where id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.assert((select count(*) = 0 from public.osint_results) and (select count(*) = 0 from public.conversation_states)
  and (select count(*) = 0 from public.channel_preferences) and (select count(*) = 0 from public.translation_queue), 'deleting a lead erases its OSINT/trust/channel/translation rows');

-- ===== MPC-8601: core-brain state write-back + interaction_log ====================================
select pg_temp.assert(to_regclass('public.interaction_log') is not null, 'interaction_log: table exists');
select pg_temp.assert(pg_temp.try_as('anon', 'select 1 from public.interaction_log') = '42501', 'interaction_log: anon must be denied');
select pg_temp.assert(pg_temp.try_as('authenticated', 'select 1 from public.interaction_log') = '42501', 'interaction_log: authenticated must be denied');
select pg_temp.assert(pg_temp.try_as('service_role', 'select 1 from public.interaction_log') = '', 'interaction_log: service_role must read');
select pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = 'public.interaction_log'::regclass), 'interaction_log: RLS must be enabled and forced');
select pg_temp.assert((select count(*) = 0 from information_schema.columns where table_schema = 'public' and table_name = 'interaction_log'
  and column_name in ('message_text','message','text','body','sender_id')), 'interaction_log: carries no message text and no sender id');

-- the write-back functions are service_role only (checked on the privilege itself: the functions run as the caller, so a
-- SQLSTATE test would also pass through the tables' own denial)
do $$
declare f text;
begin
  foreach f in array array['public.mpt_brain_record(text,text,text,text,text,text,smallint)',
                           'public.mpt_erase_chat_sender(text,text)',
                           'public.mpt_purge_expired_interaction_log()'] loop
    perform pg_temp.assert(not has_function_privilege('anon', f, 'execute'), f || ': anon must not execute');
    perform pg_temp.assert(not has_function_privilege('authenticated', f, 'execute'), f || ': authenticated must not execute');
    perform pg_temp.assert(has_function_privilege('service_role', f, 'execute'), f || ': service_role must execute');
  end loop;
end $$;

-- a state row needs a lead or a sender
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.conversation_states (channel) values ('telegram')$$) = '23514', 'conversation_states: a row needs a lead_id or a sender_id');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.conversation_states (channel, sender_id) values ('telegram', '')$$) = '23514', 'conversation_states: empty sender_id rejected');

-- first scan: creates the sender's row (no lead), state awaiting_confirmation, trust 0
select pg_temp.assert((select public.mpt_brain_record('telegram','sender-1','scan','qwen','bot.first_hexagon.title','awaiting_confirmation',0::smallint))
  = '{"state":"awaiting_confirmation","trust_level":0,"persisted":true}'::jsonb, 'brain_record: first scan result');
select pg_temp.assert((select count(*) = 1 and bool_and(lead_id is null) and bool_and(state = 'awaiting_confirmation') and bool_and(trust_level = 0)
  and bool_and(last_message_at is not null) from public.conversation_states where channel = 'telegram' and sender_id = 'sender-1'),
  'brain_record: a chat sender gets one state row without a lead');
-- "yes": confirmed, trust rises to the floor
select pg_temp.assert((select public.mpt_brain_record('telegram','sender-1','verify','rules','bot.confirmed_y.title','confirmed',1::smallint))
  = '{"state":"confirmed","trust_level":1,"persisted":true}'::jsonb, 'brain_record: confirmation raises trust to 1');
-- a later message can never lower trust, even with a lower floor and another state
select pg_temp.assert((select public.mpt_brain_record('telegram','sender-1','help','rules','bot.unknown.title','confirmed',0::smallint))
  = '{"state":"confirmed","trust_level":1,"persisted":true}'::jsonb, 'brain_record: trust never decreases');
select pg_temp.assert((select count(*) = 1 from public.conversation_states where channel = 'telegram' and sender_id = 'sender-1'), 'brain_record: repeated calls keep one row per sender');
select pg_temp.assert((select count(*) = 3 and bool_and(conversation_state_id is not null) from public.interaction_log l
  join public.conversation_states c on c.id = l.conversation_state_id where c.sender_id = 'sender-1'), 'interaction_log: one row per routed message, linked to the state row');
select pg_temp.assert((select state_before = 'awaiting_confirmation' and state_after = 'confirmed' and trust_before = 0 and trust_after = 1 and intent = 'verify'
  from public.interaction_log l join public.conversation_states c on c.id = l.conversation_state_id
  where c.sender_id = 'sender-1' and l.response_key = 'bot.confirmed_y.title'), 'interaction_log: records the before/after state and trust');

-- a NULL state keeps the current state (the Worker sends it when it could not read the sender's state)
select pg_temp.assert((select public.mpt_brain_record('telegram','sender-1','scan','rules','bot.first_hexagon.title', null, 0::smallint))
  = '{"state":"confirmed","trust_level":1,"persisted":true}'::jsonb, 'brain_record: a NULL state keeps the stored state and trust');
select pg_temp.assert((select count(*) = 1 and bool_and(state_after = 'confirmed' and trust_before = 1 and trust_after = 1)
  from public.interaction_log l join public.conversation_states c on c.id = l.conversation_state_id
  where c.sender_id = 'sender-1' and l.intent = 'scan' and l.state_before = 'confirmed'), 'interaction_log: a NULL-state call logs an unchanged state');

-- input validation
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_brain_record('telegram','s2','scan','qwen','k','bogus_state',0::smallint)$$) = '22023', 'brain_record: unknown state rejected');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_brain_record('telegram','s2','scan','qwen','k','new',6::smallint)$$) = '22023', 'brain_record: trust floor above 5 rejected');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_brain_record('telegram','s2','bogus','qwen','k','new',0::smallint)$$) = '23514', 'brain_record: unknown intent rejected');
select pg_temp.assert((select count(*) = 0 from public.conversation_states where sender_id = 's2'), 'brain_record: a rejected call leaves no state row behind');

-- channels without a state row (X) and calls without a sender are log-only
select pg_temp.assert((select public.mpt_brain_record('x', null, 'help', 'rules', 'bot.unknown.title', 'new', 0::smallint))
  = '{"state":"new","trust_level":0,"persisted":false}'::jsonb, 'brain_record: X is log-only');
select pg_temp.assert((select count(*) = 0 from public.conversation_states where channel = 'x'), 'brain_record: no state row for X');
select pg_temp.assert((select count(*) = 1 and bool_and(conversation_state_id is null) from public.interaction_log where channel = 'x'), 'interaction_log: X row is logged without a state link');

-- erasing a chat sender removes its state and its log rows, and only those
select pg_temp.assert((select public.mpt_erase_chat_sender('telegram', 'sender-1')) = 1, 'mpt_erase_chat_sender: removes the sender row');
select pg_temp.assert((select count(*) = 0 from public.interaction_log where channel = 'telegram'), 'mpt_erase_chat_sender: log rows cascade');
select pg_temp.assert((select count(*) = 1 from public.interaction_log where channel = 'x'), 'mpt_erase_chat_sender: other log rows stay');
select pg_temp.assert((select public.mpt_erase_chat_sender('telegram', 'sender-1')) = 0, 'mpt_erase_chat_sender: erasing twice is a no-op');

-- retention purge
update public.interaction_log set retain_until = now() - interval '1 day';
select pg_temp.assert((select public.mpt_purge_expired_interaction_log()) = 1, 'mpt_purge_expired_interaction_log: removes expired rows');
select pg_temp.assert((select count(*) = 0 from public.interaction_log), 'mpt_purge_expired_interaction_log: table is empty after purge');

-- an existing lead-owned row still works next to sender-owned rows, and deleting the lead still erases it
insert into public.leads (id, email) values ('00000000-0000-0000-0000-0000000000c8', 'mpc8601@example.com');
insert into public.conversation_states (lead_id, channel, sender_id) values ('00000000-0000-0000-0000-0000000000c8', 'telegram', 'sender-lead');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.conversation_states (channel, sender_id) values ('telegram', 'sender-lead')$$) = '23505', 'conversation_states: one row per channel and sender');
select pg_temp.assert(public.mpt_brain_record('telegram','sender-lead','scan','qwen','bot.first_hexagon.title','awaiting_confirmation',0::smallint) is not null, 'brain_record: works for a sender that also has a lead');
delete from public.leads where id = '00000000-0000-0000-0000-0000000000c8';
select pg_temp.assert((select count(*) = 0 from public.conversation_states where sender_id = 'sender-lead') and (select count(*) = 0 from public.interaction_log where channel = 'telegram'),
  'deleting a lead erases its sender-linked state and log rows');

-- ===== MPC-7450: hk_spam_registrations is anon INSERT-only, no phone column, day-10 view for service_role ====
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public'
  and table_name = 'hk_spam_registrations' and column_name ilike any (array['%phone%', '%mobile%', '%msisdn%', '%number%'])),
  'hk_spam_registrations must not have a phone number column');
select pg_temp.assert(pg_temp.try_as('anon',
  $$insert into public.hk_spam_registrations (platform, language, protection_date) values ('ios', 'en', '2026-10-23')$$) = '',
  'hk_spam_registrations: anon may insert');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.hk_spam_registrations$$) = '42501', 'hk_spam_registrations: anon must not select');
select pg_temp.assert(pg_temp.try_as('anon', $$update public.hk_spam_registrations set email = 'x@y.zz'$$) = '42501', 'hk_spam_registrations: anon must not update');
select pg_temp.assert(pg_temp.try_as('anon', $$delete from public.hk_spam_registrations$$) = '42501', 'hk_spam_registrations: anon must not delete');
select pg_temp.assert(pg_temp.try_as('authenticated', $$insert into public.hk_spam_registrations (platform, language, protection_date) values ('ios', 'en', '2026-10-23')$$) = '42501',
  'hk_spam_registrations: authenticated has no insert');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date) values ('windows', 'en', '2026-10-23')$$) = '23514', 'platform is constrained');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, reminder_consent) values ('ios', 'en', '2026-10-23', true)$$) = '23514', 'consent needs an email');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, marketing_consent) values ('ios', 'en', '2026-10-23', true)$$) = '23514', 'marketing consent needs an email');
select pg_temp.assert((select column_default from information_schema.columns where table_name = 'hk_spam_registrations' and column_name = 'marketing_consent') = 'false', 'marketing_consent defaults to false');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, email) values ('ios', 'en', '2026-10-23', 'not-an-email')$$) = '23514', 'email shape is checked');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.hk_spam_due_reminders$$) = '42501', 'hk_spam_due_reminders: anon must not read');
select pg_temp.assert(pg_temp.try_as('service_role', $$select 1 from public.hk_spam_due_reminders$$) = '', 'hk_spam_due_reminders: service_role reads');

set local role service_role;
insert into public.hk_spam_registrations (platform, language, protection_date, email, reminder_consent) values
  ('android', 'yue', (now() at time zone 'Asia/Hong_Kong')::date, 'due@example.com', true),                       -- due
  ('android', 'en',  (now() at time zone 'Asia/Hong_Kong')::date, 'noconsent@example.com', false),                -- no consent
  ('ios',     'en',  (now() at time zone 'Asia/Hong_Kong')::date, null, false),                                   -- no email
  ('ios',     'en',  (now() at time zone 'Asia/Hong_Kong')::date + 1, 'tomorrow@example.com', true);              -- not today
select pg_temp.assert((select count(*) from public.hk_spam_due_reminders) = 1 and (select email from public.hk_spam_due_reminders) = 'due@example.com',
  'hk_spam_due_reminders: only today + email + consent');
reset role;

-- ===== MPC-7448: reminder_sent_at (at-most-once) and email_suppressions =====
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, reminder_sent_at) values ('ios', 'en', '2026-10-23', now())$$) = '42501',
  'hk_spam_registrations: anon cannot set reminder_sent_at');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, email, reminder_consent, marketing_consent, utm_source, source_page) values ('ios', 'yue', '2026-10-23', 'a@example.com', true, true, 'x', '/HongKongSpam')$$) = '',
  'hk_spam_registrations: anon can still insert all the form columns');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.email_suppressions$$) = '42501', 'email_suppressions: anon must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.email_suppressions (email_hash) values (repeat('a', 64))$$) = '42501', 'email_suppressions: anon must not insert');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.email_suppressions$$) = '42501', 'email_suppressions: authenticated must not read');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.email_suppressions (email_hash, source) values (repeat('a', 64), 'unsubscribe')$$) = '', 'email_suppressions: service_role inserts');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.email_suppressions (email_hash) values (repeat('a', 64))$$) = '23505', 'email_suppressions: one row per hash');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.email_suppressions (email_hash) values ('not-a-hash')$$) = '23514', 'email_suppressions: hash shape is checked');

set local role service_role;
insert into public.hk_spam_registrations (platform, language, protection_date, email, reminder_consent) values
  ('ios', 'en', (now() at time zone 'Asia/Hong_Kong')::date, 'claim@example.com', true);
select pg_temp.assert((select count(*) from public.hk_spam_due_reminders where email = 'claim@example.com') = 1, 'due view: unsent row is listed');
select pg_temp.assert((select count(*) from public.hk_spam_registrations where email = 'claim@example.com' and reminder_sent_at is null) = 1, 'reminder_sent_at starts null');
update public.hk_spam_registrations set reminder_sent_at = now() where email = 'claim@example.com' and reminder_sent_at is null;
select pg_temp.assert((select count(*) from public.hk_spam_due_reminders where email = 'claim@example.com') = 0, 'due view: a claimed row is no longer listed');
with u as (update public.hk_spam_registrations set reminder_sent_at = now() where email = 'claim@example.com' and reminder_sent_at is null returning 1)
  select pg_temp.assert(count(*) = 0, 'claim is atomic: a second claim matches nothing') from u;
reset role;

-- ===== MPC-7538: marketing consent, 90-day retention job, deletion/access routes =====
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, email, marketing_consent) values ('ios', 'en', '2026-10-23', 'tips@example.com', true)$$) = '',
  'hk_spam: anon may insert marketing_consent with an email');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.hk_spam_registrations (platform, language, protection_date, marketing_consent) values ('ios', 'en', '2026-10-23', true)$$) = '23514',
  'hk_spam: marketing consent needs an email');
select pg_temp.assert((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'hk_spam_registrations' and column_name = 'marketing_consent') = 'false',
  'hk_spam: marketing_consent defaults to false (unticked)');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.hk_spam_marketing_recipients$$) = '42501', 'hk_spam_marketing_recipients: anon must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_purge_expired_hk_spam(true)$$) = '42501', 'mpt_purge_expired_hk_spam: anon must not run');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_delete_hk_spam_by_email('a@example.com')$$) = '42501', 'mpt_delete_hk_spam_by_email: anon must not run');
select pg_temp.assert(pg_temp.try_as('anon', $$select * from public.mpt_export_hk_spam_by_email('a@example.com')$$) = '42501', 'mpt_export_hk_spam_by_email: anon must not run');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.hk_spam_deletion_log$$) = '42501', 'hk_spam_deletion_log: anon must not read');

set local role service_role;
delete from public.hk_spam_registrations;
insert into public.hk_spam_registrations (platform, language, protection_date, email, reminder_consent, marketing_consent) values
  ('ios', 'en',  (now() at time zone 'Asia/Hong_Kong')::date - 91, 'old-reminder@example.com', true,  false),   -- past 90 days, no marketing: deleted
  ('ios', 'en',  (now() at time zone 'Asia/Hong_Kong')::date - 90, 'edge@example.com',         true,  false),   -- exactly 90 days: deleted
  ('ios', 'en',  (now() at time zone 'Asia/Hong_Kong')::date - 89, 'recent@example.com',       true,  false),   -- 89 days: kept
  ('ios', 'yue', (now() at time zone 'Asia/Hong_Kong')::date - 200, 'tips@example.com',        true,  true),    -- marketing consent: kept
  ('ios', 'yue', (now() at time zone 'Asia/Hong_Kong')::date - 200, 'unsub@example.com',       false, true),    -- unsubscribed: consent ends, then deleted
  ('ios', 'en',  (now() at time zone 'Asia/Hong_Kong')::date - 300, null,                      false, false);   -- no email: the row still goes
insert into public.email_suppressions (email_hash, source) values (encode(sha256(convert_to('unsub@example.com', 'UTF8')), 'hex'), 'unsubscribe');
select pg_temp.assert((select count(*) from public.hk_spam_marketing_recipients) = 1 and (select email from public.hk_spam_marketing_recipients) = 'tips@example.com',
  'marketing recipients: only marketing_consent = true and not unsubscribed');
select pg_temp.assert((public.mpt_purge_expired_hk_spam(true)->>'rows_deleted')::int = 4, 'purge dry run counts 4 rows');
select pg_temp.assert((select count(*) from public.hk_spam_registrations) = 6, 'purge dry run deletes nothing');
select pg_temp.assert((public.mpt_purge_expired_hk_spam()->>'rows_deleted')::int = 4, 'purge deletes 4 rows');
select pg_temp.assert((select count(*) from public.hk_spam_registrations) = 2
  and exists (select 1 from public.hk_spam_registrations where email = 'recent@example.com')
  and exists (select 1 from public.hk_spam_registrations where email = 'tips@example.com'),
  'purge keeps the 89-day row and the marketing-consent row');
select pg_temp.assert((select count(*) from public.hk_spam_deletion_log where kind = 'purge' and rows_deleted = 4 and consent_ended = 1) = 1
  and (select count(*) from public.hk_spam_deletion_log where kind = 'purge_dry_run') = 1, 'purge is logged, counts only');
select pg_temp.assert((select count(*) from public.mpt_export_hk_spam_by_email(' TIPS@example.com ')) = 1, 'export finds the record by email');
select pg_temp.assert(public.mpt_delete_hk_spam_by_email('Tips@Example.com') = 1, 'deletion by email reports one record');
select pg_temp.assert(not exists (select 1 from public.hk_spam_registrations where email = 'tips@example.com'), 'deletion by email removes the record');
reset role;

-- ===== MPC-7465: web_scans + web_scan_contacts (service_role only) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.web_scans$$) = '42501', 'web_scans: anon must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.web_scans (hexagon_count, results, results_bytes) values (1, '[{}]', 4)$$) = '42501', 'web_scans: anon must not insert');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.web_scan_contacts$$) = '42501', 'web_scan_contacts: authenticated must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.web_scan_funnel$$) = '42501', 'web_scan_funnel: anon must not read');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scans (hexagon_count, results, results_bytes) values (2, '[{}]', 4)$$) = '23514', 'web_scans: hexagon_count must match results');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scans (hexagon_count, results, results_bytes) values (1, '{}', 2)$$) = '23514', 'web_scans: results must be an array');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_contacts (web_scan_id, channel, contact_id) values (gen_random_uuid(), 'email', gen_random_uuid())$$) = '23503', 'web_scan_contacts: scan number must exist');
select pg_temp.assert((select relforcerowsecurity from pg_class where oid = 'public.web_scans'::regclass) and (select relforcerowsecurity from pg_class where oid = 'public.web_scan_contacts'::regclass), 'web scan tables: RLS forced');

set local role service_role;
insert into public.web_scans (id, hexagon_count, results, results_bytes) values
  ('00000000-0000-4000-8000-000000007465', 1, '[{"id":"browser","label":"Browser","value":"Testfox 1"}]', 50),
  ('00000000-0000-4000-8000-000000007466', 1, '[{"id":"browser","label":"Browser","value":"Testfox 2"}]', 50);
insert into public.web_scan_contacts (web_scan_id, channel, contact_id) values ('00000000-0000-4000-8000-000000007465', 'email', gen_random_uuid());
insert into public.web_scan_contacts (web_scan_id, channel, contact_id) values ('00000000-0000-4000-8000-000000007465', 'telegram', gen_random_uuid());   -- a new channel needs no schema change
update public.web_scan_contacts set save_consent_at = now(), save_consent_version = '2026-10-12-v1' where web_scan_id = '00000000-0000-4000-8000-000000007465' and channel = 'email';   -- MPC-7470: consent record on the link
select pg_temp.assert((select count(*) from public.web_scan_contacts where web_scan_id = '00000000-0000-4000-8000-000000007465' and save_consent_at is not null and save_consent_version = '2026-10-12-v1') = 1, 'web_scan_contacts: stores the save-consent time and wording version (MPC-7470)');
select pg_temp.assert((select sum(scans_completed) from public.web_scan_funnel) >= 2 and (select sum(scans_with_contact) from public.web_scan_funnel) >= 1
  and (select sum(scans_without_contact) from public.web_scan_funnel) >= 1, 'web_scan_funnel: counts scans with and without a contact');
reset role;

-- ===== MPC-7470: web scan retention purge (service_role only; 90 days unlinked, 12 months linked) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_purge_expired_web_scans()$$) = '42501', 'mpt_purge_expired_web_scans: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_purge_expired_web_scans()$$) = '42501', 'mpt_purge_expired_web_scans: authenticated must not execute');

-- ===== MPC-7488: deletion by scan number, retention setting, dry run, deletion log (service_role only) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_delete_web_scan(gen_random_uuid())$$) = '42501', 'mpt_delete_web_scan: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_export_web_scan(gen_random_uuid())$$) = '42501', 'mpt_export_web_scan: authenticated must not execute');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_purge_expired_web_scans(true)$$) = '42501', 'mpt_purge_expired_web_scans(dry run): anon must not execute');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.web_scan_deletion_log$$) = '42501', 'web_scan_deletion_log: anon must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.web_scan_retention$$) = '42501', 'web_scan_retention: anon must not read');
select pg_temp.assert((select months from public.web_scan_retention) = 12 and (select unlinked_days from public.web_scan_retention) = 90, 'web_scan_retention: defaults are 12 months, 90 days unlinked');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_retention (id, months) values (false, 6)$$) = '23514', 'web_scan_retention: only one row is possible');

set local role service_role;
-- fixtures (made-up ids): A old+linked, B old+unlinked (past 90 days, under 12 months), C recent, D recent+linked, E older than 12 months, unlinked
insert into public.web_scans (id, created_at, hexagon_count, results, results_bytes) values
  ('00000000-0000-4000-8000-0000000074a1', now() - interval '13 months', 1, '[{"id":"browser","label":"Browser","value":"Testfox A"}]', 50),
  ('00000000-0000-4000-8000-0000000074a2', now() - interval '120 days',  1, '[{"id":"browser","label":"Browser","value":"Testfox B"}]', 50),
  ('00000000-0000-4000-8000-0000000074a3', now() - interval '10 days',   1, '[{"id":"browser","label":"Browser","value":"Testfox C"}]', 50),
  ('00000000-0000-4000-8000-0000000074a4', now() - interval '10 days',   1, '[{"id":"browser","label":"Browser","value":"Testfox D"}]', 50),
  ('00000000-0000-4000-8000-0000000074a5', now() - interval '14 months', 1, '[{"id":"browser","label":"Browser","value":"Testfox E"}]', 50);
insert into public.web_scan_contacts (web_scan_id, channel, contact_id) values
  ('00000000-0000-4000-8000-0000000074a1', 'email', gen_random_uuid()),
  ('00000000-0000-4000-8000-0000000074a4', 'email', gen_random_uuid());
delete from public.web_scan_deletion_log;

-- dry run: reports the count, deletes nothing, logs a dry-run row
select pg_temp.assert((public.mpt_purge_expired_web_scans(true)->>'scans')::int = 3 and (public.mpt_purge_expired_web_scans(true)->>'dry_run')::boolean, 'purge dry run: counts A, B and E');
select pg_temp.assert((select count(*) from public.web_scans where id::text like '00000000-0000-4000-8000-0000000074a%') = 5, 'purge dry run: nothing deleted');
select pg_temp.assert((select count(*) from public.web_scan_deletion_log where kind = 'purge_dry_run') = 2 and (select count(*) from public.web_scan_deletion_log where kind = 'purge') = 0, 'purge dry run: logged as a dry run');

-- the period is one setting: shorten unlinked_days off and months to 12 -> only the over-12-months scans go (A linked, E unlinked)
update public.web_scan_retention set unlinked_days = null;
select pg_temp.assert((public.mpt_purge_expired_web_scans(true)->>'scans')::int = 2, 'retention setting: with unlinked_days off only the 12-month rule applies');
update public.web_scan_retention set unlinked_days = 90;

-- real run: A (old, linked), B (unlinked past 90 days), E (older than 12 months) go; C and D stay
create temp table purge_runs as select 1 as n, public.mpt_purge_expired_web_scans() as j;
insert into purge_runs select 2, public.mpt_purge_expired_web_scans(false);
select pg_temp.assert((select (j->>'scans')::int from purge_runs where n = 1) = 3 and (select (j->>'scans')::int from purge_runs where n = 2) = 0, 'purge: deletes A, B, E and nothing on a second run');
select pg_temp.assert((select array_agg(right(id::text, 2) order by id) from public.web_scans where id::text like '00000000-0000-4000-8000-0000000074a%') = array['a3','a4'], 'purge: keeps the recent scans');
select pg_temp.assert((select count(*) from public.web_scan_contacts where web_scan_id = '00000000-0000-4000-8000-0000000074a1') = 0, 'purge: the contact link goes with its scan');
select pg_temp.assert((select scans_deleted from public.web_scan_deletion_log where kind = 'purge' order by id limit 1) = 3 and (select links_deleted from public.web_scan_deletion_log where kind = 'purge' order by id limit 1) = 1, 'purge: count logged');

-- export and delete by scan number
select pg_temp.assert((public.mpt_export_web_scan('00000000-0000-4000-8000-0000000074a4')->'web_scan'->>'id') = '00000000-0000-4000-8000-0000000074a4'
  and jsonb_array_length(public.mpt_export_web_scan('00000000-0000-4000-8000-0000000074a4')->'contact_links') = 1, 'export by scan number: returns the scan and its links');
select pg_temp.assert((public.mpt_export_web_scan(gen_random_uuid())->'web_scan') = 'null'::jsonb, 'export by scan number: unknown number returns nothing');
create temp table delete_run as select public.mpt_delete_web_scan('00000000-0000-4000-8000-0000000074a4') as j;
select pg_temp.assert((select (j->>'scans_deleted')::int = 1 and (j->>'contact_links_deleted')::int = 1 from delete_run), 'delete by scan number: reports one scan and one link deleted');
select pg_temp.assert((select count(*) from public.web_scan_contacts where web_scan_id = '00000000-0000-4000-8000-0000000074a4') = 0
  and (select count(*) from public.web_scans where id = '00000000-0000-4000-8000-0000000074a4') = 0, 'delete by scan number: removes the scan and its contact link');
select pg_temp.assert((select count(*) from public.web_scans where id = '00000000-0000-4000-8000-0000000074a3') = 1, 'delete by scan number: leaves other scans');
create temp table delete_run2 as select public.mpt_delete_web_scan(gen_random_uuid()) as j;
select pg_temp.assert((select (j->>'found')::boolean = false and (j->>'scans_deleted')::int = 0 from delete_run2), 'delete by scan number: unknown number deletes nothing');
select pg_temp.assert((select count(*) from public.web_scan_deletion_log where kind = 'by_scan_number') = 2, 'delete by scan number: each call is logged');
-- the log holds counts only: no uuid, no email, no browser value anywhere in it
select pg_temp.assert(not exists (select 1 from public.web_scan_deletion_log l where l::text ~* '[0-9a-f]{8}-[0-9a-f]{4}-|@|Testfox'), 'deletion log: no scan number, email or value');
reset role;

-- ===== MPC-7490: edge_visits (service_role only), IP cut for person/unknown after the retention setting =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.edge_visits$$) = '42501', 'edge_visits: anon must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.edge_visits (path, method, class, rule, ruleset_version) values ('/', 'GET', 'person', 'R8', 'v')$$) = '42501', 'edge_visits: anon must not insert');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.edge_visit_retention$$) = '42501', 'edge_visit_retention: authenticated must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_cut_edge_visit_ips()$$) = '42501', 'mpt_cut_edge_visit_ips: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_cut_edge_visit_ips(true)$$) = '42501', 'mpt_cut_edge_visit_ips: authenticated must not execute');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.edge_visits (path, method, class, rule, ruleset_version) values ('/', 'GET', 'robot', 'R8', 'v')$$) = '23514', 'edge_visits: class must be one of the four');
select pg_temp.assert((select relforcerowsecurity from pg_class where oid = 'public.edge_visits'::regclass) and (select relforcerowsecurity from pg_class where oid = 'public.edge_visit_retention'::regclass), 'edge visit tables: RLS forced');
select pg_temp.assert((select ip_days from public.edge_visit_retention) = 7, 'edge_visit_retention: 7 days (MPC-9891, design decision 4)');
-- made-up rows: 40 days old (older than the 30-day default) and 5 days old, one per class; documentation-range IPs only
insert into public.edge_visits (seen_at, path, method, status, user_agent, ip, class, rule, ruleset_version) values
  (now() - interval '40 days', '/', 'GET', 200, 'ExampleBrowser/1.0', '192.0.2.10', 'person',  'R8', 'test'),
  (now() - interval '40 days', '/', 'GET', 200, 'ExampleBrowser/1.0', '192.0.2.11', 'unknown', 'R5', 'test'),
  (now() - interval '40 days', '/', 'GET', 200, 'ExampleAIBot/1.0',   '192.0.2.12', 'ai',      'R1', 'test'),
  (now() - interval '40 days', '/', 'GET', 200, 'ExampleCrawler/1.0', '192.0.2.13', 'bot',     'R4', 'test'),
  (now() - interval '5 days',  '/', 'GET', 200, 'ExampleBrowser/1.0', '192.0.2.14', 'person',  'R8', 'test');
create temp table cut_dry as select public.mpt_cut_edge_visit_ips(true) as j;
select pg_temp.assert((select (j->>'ips_cut')::int = 2 and (j->>'dry_run')::boolean from cut_dry) and (select count(*) from public.edge_visits where ip is not null) = 5, 'edge ip cut: dry run counts person+unknown only and changes nothing');
create temp table cut_run as select public.mpt_cut_edge_visit_ips(false) as j;
select pg_temp.assert((select (j->>'ips_cut')::int = 2 from cut_run), 'edge ip cut: cuts the old person and unknown rows');
select pg_temp.assert((select count(*) from public.edge_visits where class in ('person','unknown') and seen_at < now() - interval '30 days' and ip is not null) = 0, 'edge ip cut: no old person/unknown IP left');
select pg_temp.assert((select count(*) from public.edge_visits where class in ('bot','ai') and ip is not null) = 2, 'edge ip cut: bot and ai rows kept in full');
select pg_temp.assert((select ip from public.edge_visits where ip is not null and class = 'person') = '192.0.2.14', 'edge ip cut: recent person row keeps its IP');
select pg_temp.assert((select count(*) from public.edge_visits where ip is null and ip_cut_at is not null and user_agent is not null and path = '/' and rule is not null) = 2, 'edge ip cut: the rest of a cut row stays');
update public.edge_visit_retention set ip_days = 3;
select pg_temp.assert((select (public.mpt_cut_edge_visit_ips(false)->>'ips_cut')::int) = 1, 'edge ip cut: reads the retention setting (3 days cuts the 5-day-old person row)');
-- MPC-9891: machine-mirror retention: bot and ai rows lose the IP after the raw window and the full header copies after 30 days
update public.edge_visits set all_headers = '{"x":"example"}'::jsonb, cf = '{"y":"example"}'::jsonb where class in ('bot','ai');
create temp table mm_dry as select public.mpt_machine_mirror_retention(true) as j;
select pg_temp.assert((select (j->>'ips_cut')::int = 2 and (j->>'headers_dropped')::int = 2 and (j->>'dry_run')::boolean from mm_dry) and (select count(*) from public.edge_visits where class in ('bot','ai') and ip is not null) = 2, 'machine mirror: dry run counts and changes nothing');
create temp table mm_run as select public.mpt_machine_mirror_retention(false) as j;
select pg_temp.assert((select (j->>'ips_cut')::int = 2 and (j->>'headers_dropped')::int = 2 from mm_run), 'machine mirror: cuts the old bot and ai IPs and headers');
select pg_temp.assert((select count(*) from public.edge_visits where class in ('bot','ai') and (ip is not null or all_headers <> '{}'::jsonb or cf <> '{}'::jsonb)) = 0 and (select count(*) from public.edge_visits where class in ('bot','ai') and user_agent is not null and rule is not null) = 2, 'machine mirror: user agent and rule stay');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_machine_mirror_retention(true)$$) = '42501', 'machine mirror: anon must not execute');
reset role;

-- ===== MPC-7493: learning loop: web_scan_events, web_scan_returns, mpt_learning_loop (service_role only; aggregates only) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.web_scan_events$$) = '42501', 'web_scan_events: anon must not read');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.web_scan_returns$$) = '42501', 'web_scan_returns: authenticated must not read');
select pg_temp.assert(pg_temp.try_as('anon', $$insert into public.web_scan_events (web_scan_id, step) values (gen_random_uuid(), 'results_viewed')$$) = '42501', 'web_scan_events: anon must not insert');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_learning_loop(now() - interval '7 days', now())$$) = '42501', 'mpt_learning_loop: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_learning_loop(now() - interval '7 days', now())$$) = '42501', 'mpt_learning_loop: authenticated must not execute');
select pg_temp.assert((select relforcerowsecurity from pg_class where oid = 'public.web_scan_events'::regclass) and (select relforcerowsecurity from pg_class where oid = 'public.web_scan_returns'::regclass), 'learning loop tables: RLS forced');

set local role service_role;
-- made-up scans. Window [now-9.5d, now-2d), grace 24h. S1 stayer; S2, S3, S4 leavers; S5 too young to call a leaver. S0 and S00 are older scans outside the window.
insert into public.web_scans (id, created_at, hexagon_count, results, results_bytes) values
  ('00000000-0000-4000-8000-000000007490', now() - interval '45 days',  1, '[{"id":"screen","label":"Screen","value":"x","status":"found"}]', 50),
  ('00000000-0000-4000-8000-000000007491', now() - interval '20 days',  1, '[{"id":"screen","label":"Screen","value":"x","status":"found"}]', 50),
  ('00000000-0000-4000-8000-000000007493', now() - interval '9 days',   2, '[{"id":"screen","label":"Screen","value":"x","status":"found"},{"id":"dns","label":"DNS","value":"x","status":"not_checked"}]', 100),
  ('00000000-0000-4000-8000-000000007494', now() - interval '8 days',   2, '[{"id":"screen","label":"Screen","value":"x","status":"found"},{"id":"dns","label":"DNS","value":"x","status":"found"}]', 100),
  ('00000000-0000-4000-8000-000000007495', now() - interval '7 days',   2, '[{"id":"screen","label":"Screen","value":"x","status":"found"},{"id":"dns","label":"DNS","value":"x","status":"not_checked"}]', 100),
  ('00000000-0000-4000-8000-000000007496', now() - interval '6 days',   1, '[{"id":"screen","label":"Screen","value":"x","status":"not_checked"}]', 50),
  ('00000000-0000-4000-8000-000000007497', now() - interval '60 hours', 1, '[{"id":"screen","label":"Screen","value":"x","status":"found"}]', 50),
  ('00000000-0000-4000-8000-000000007498', now() - interval '1 day',    1, '[{"id":"screen","label":"Screen","value":"x","status":"found"}]', 50);
insert into public.web_scan_contacts (web_scan_id, channel, contact_id) values
  ('00000000-0000-4000-8000-000000007493', 'email', gen_random_uuid()),
  ('00000000-0000-4000-8000-000000007498', 'email', gen_random_uuid());   -- outside the window
insert into public.web_scan_events (web_scan_id, step, seconds) values
  ('00000000-0000-4000-8000-000000007493', 'scan_finished', null), ('00000000-0000-4000-8000-000000007493', 'results_viewed', null),
  ('00000000-0000-4000-8000-000000007493', 'contact_step_opened', null), ('00000000-0000-4000-8000-000000007493', 'contact_given', null), ('00000000-0000-4000-8000-000000007493', 'results_time', 40),
  ('00000000-0000-4000-8000-000000007494', 'scan_finished', null), ('00000000-0000-4000-8000-000000007494', 'results_viewed', null),
  ('00000000-0000-4000-8000-000000007494', 'contact_step_opened', null), ('00000000-0000-4000-8000-000000007494', 'results_time', 10),
  ('00000000-0000-4000-8000-000000007495', 'scan_finished', null), ('00000000-0000-4000-8000-000000007495', 'results_viewed', null), ('00000000-0000-4000-8000-000000007495', 'results_time', 20),
  ('00000000-0000-4000-8000-000000007496', 'scan_finished', null),
  ('00000000-0000-4000-8000-000000007497', 'scan_finished', null);
-- returns: S3 came back 3 days after S2 (7 and 30 days); S4 came back after 39 days (neither); S5 after 14 days (30 days only)
insert into public.web_scan_returns (web_scan_id, previous_scan_id, returned_at) values
  ('00000000-0000-4000-8000-000000007495', '00000000-0000-4000-8000-000000007494', (select created_at + interval '3 days' from public.web_scans where id = '00000000-0000-4000-8000-000000007494')),
  ('00000000-0000-4000-8000-000000007496', '00000000-0000-4000-8000-000000007490', now() - interval '6 days'),
  ('00000000-0000-4000-8000-000000007497', '00000000-0000-4000-8000-000000007491', now() - interval '60 hours');

-- step rules
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_events (web_scan_id, step) values ('00000000-0000-4000-8000-000000007496', 'results_time')$$) = '23514', 'web_scan_events: results_time needs seconds');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_events (web_scan_id, step, seconds) values ('00000000-0000-4000-8000-000000007496', 'results_viewed', 5)$$) = '23514', 'web_scan_events: only results_time carries seconds');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_events (web_scan_id, step, seconds) values ('00000000-0000-4000-8000-000000007496', 'results_time', 4000)$$) = '23514', 'web_scan_events: seconds capped at one hour');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_events (web_scan_id, step) values ('00000000-0000-4000-8000-000000007496', 'purchase')$$) = '23514', 'web_scan_events: only the six steps');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_events (web_scan_id, step) values ('00000000-0000-4000-8000-000000007496', 'scan_finished')$$) = '23505', 'web_scan_events: one row per step per scan');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_events (web_scan_id, step) values (gen_random_uuid(), 'scan_finished')$$) = '23503', 'web_scan_events: the scan number must exist');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_returns (web_scan_id, previous_scan_id) values ('00000000-0000-4000-8000-000000007496', '00000000-0000-4000-8000-000000007496')$$) = '23514', 'web_scan_returns: a scan cannot return to itself');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.web_scan_returns (web_scan_id, previous_scan_id) values ('00000000-0000-4000-8000-000000007494', gen_random_uuid())$$) = '23503', 'web_scan_returns: the earlier scan number must exist');

-- rollup
create temp table loop_run as select public.mpt_learning_loop(now() - interval '9 days 12 hours', now() - interval '2 days', 24) as j;
select pg_temp.assert((select (j->>'finished')::int = 5 and (j->>'contacts_given')::int = 1 from loop_run), 'learning loop: scans finished against contacts given');
select pg_temp.assert((select (j->>'leavers')::int = 3 and (j->>'pending')::int = 1 from loop_run), 'learning loop: three leavers; a scan under 24 hours old is pending, not a leaver');
select pg_temp.assert((select (j->'leavers_last_step'->>'scan_finished')::int = 1 and (j->'leavers_last_step'->>'results_viewed')::int = 1 and (j->'leavers_last_step'->>'contact_step_opened')::int = 1 from loop_run), 'learning loop: last step reached by those who left');
select pg_temp.assert((select (j->'results_seconds'->>'leavers_n')::int = 2 and (j->'results_seconds'->>'leavers_avg')::numeric = 15.0 and (j->'results_seconds'->>'stayers_n')::int = 1 and (j->'results_seconds'->>'stayers_avg')::numeric = 40.0 from loop_run), 'learning loop: time on results, leavers vs stayers');
select pg_temp.assert((select (h->>'leavers_found')::int = 2 and (h->>'leavers_total')::int = 3 and (h->>'stayers_found')::int = 1 and (h->>'stayers_total')::int = 1 from loop_run, jsonb_array_elements(j->'hexagons') h where h->>'id' = 'screen'), 'learning loop: hexagon shown as a finding to leavers vs stayers (screen)');
select pg_temp.assert((select (h->>'leavers_found')::int = 1 and (h->>'leavers_total')::int = 2 and (h->>'stayers_found')::int = 0 and (h->>'stayers_total')::int = 1 from loop_run, jsonb_array_elements(j->'hexagons') h where h->>'id' = 'dns'), 'learning loop: hexagon shown as a finding to leavers vs stayers (dns)');
select pg_temp.assert((select (j->'returns'->>'returned_total')::int = 3 and (j->'returns'->>'within_7_days')::int = 1 and (j->'returns'->>'within_30_days')::int = 2 from loop_run), 'learning loop: returned within 7 and 30 days');
select pg_temp.assert((select not (j::text ~* '(0000-4000|@|Testfox)') from loop_run), 'learning loop: the result holds no scan number or value, only counts');
select pg_temp.assert((select (public.mpt_learning_loop(now() - interval '400 days', now() - interval '390 days')->>'finished')::int = 0), 'learning loop: an empty window returns zero, not an error');

-- steps and returns go with the scan when it is deleted by its scan number (the visitor's right) and by the clean-up
create temp table loop_delete as select public.mpt_delete_web_scan('00000000-0000-4000-8000-000000007494') as j;
select pg_temp.assert((select count(*) from public.web_scan_events where web_scan_id = '00000000-0000-4000-8000-000000007494') = 0, 'delete by scan number: its funnel steps go too');
select pg_temp.assert((select count(*) from public.web_scan_returns where previous_scan_id = '00000000-0000-4000-8000-000000007494' or web_scan_id = '00000000-0000-4000-8000-000000007494') = 0, 'delete by scan number: return links to or from it go too');
select pg_temp.assert((select count(*) from public.web_scan_events where web_scan_id = '00000000-0000-4000-8000-000000007493') = 5, 'delete by scan number: other scans keep their steps');
create temp table loop_purge as select public.mpt_purge_expired_web_scans(false) as j;   -- S0 is 45 days old and never linked (>90 days? no): keep; nothing here is past retention
select pg_temp.assert((select count(*) from public.web_scans where id = '00000000-0000-4000-8000-000000007490') = 1, 'clean-up leaves recent scans (and their returns) alone');
reset role;
-- MPC-7492: machine mirror aggregate. Fresh made-up rows in a window far in the past so earlier test rows do not interfere.
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_machine_visits_daily(now() - interval '1 day', now())$$) = '42501', 'mpt_machine_visits_daily: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_machine_visits_daily(now() - interval '1 day', now())$$) = '42501', 'mpt_machine_visits_daily: authenticated must not execute');
delete from public.edge_visits;
insert into public.edge_visits (seen_at, path, method, status, user_agent, ip, class, rule, ruleset_version) values
  ('2031-03-02 01:00+00', '/robots.txt', 'GET', 200, 'ExampleAIBot/1.0', '192.0.2.20', 'ai',      'R1', 'test'),
  ('2031-03-02 01:01+00', '/',           'GET', 200, 'ExampleAIBot/1.0', '192.0.2.20', 'ai',      'R1', 'test'),
  ('2031-03-02 01:02+00', '/blog/a',     'GET', 200, 'ExampleAIBot/1.0', '192.0.2.20', 'ai',      'R1', 'test'),
  ('2031-03-02 01:03+00', '/missing',    'GET', 404, 'ExampleAIBot/1.0', '192.0.2.20', 'ai',      'R1', 'test'),
  ('2031-03-02 02:00+00', '/',           'GET', 200, 'ExampleCrawler/1.0', '192.0.2.21', 'bot',   'R4', 'test'),
  ('2031-03-02 03:00+00', '/',           'GET', 200, 'ExampleBrowser/1.0', '192.0.2.22', 'person','R8', 'test'),
  ('2031-03-02 03:01+00', '/',           'GET', 200, 'ExampleBrowser/1.0', '192.0.2.23', 'unknown','R5', 'test'),
  ('2031-03-01 01:00+00', '/',           'GET', 200, 'ExampleAIBot/1.0', '192.0.2.20', 'ai',      'R1', 'test');
create temp table mv as select public.mpt_machine_visits_daily('2031-03-02 00:00+00', '2031-03-03 00:00+00') as j;
select pg_temp.assert((select (j->>'total_requests')::int = 7 and (j->>'machine_requests')::int = 5 from mv), 'machine visits: totals count every class, machine requests only bot+ai');
select pg_temp.assert((select jsonb_array_length(j->'rows') = 2 from mv) and not (select j::text like '%ExampleBrowser%' or j::text like '%192.0.2.%' from mv), 'machine visits: no person or unknown row and no IP in the output');
select pg_temp.assert((select (r->>'requests')::int = 4 and (r->>'robots_fetches')::int = 1 and r->'pages' = '["/", "/blog/a"]'::jsonb from mv, jsonb_array_elements(j->'rows') r where r->>'user_agent' = 'ExampleAIBot/1.0'), 'machine visits: requests, robots.txt fetches and pages served (no robots.txt, no 404)');
select pg_temp.assert((select r->>'first_ever' = '2031-03-01T01:00:00+00:00' from mv, jsonb_array_elements(j->'rows') r where r->>'user_agent' = 'ExampleAIBot/1.0'), 'machine visits: first_ever looks past the window');

-- ===== MPC-7494: recognition candidates (save + recognise consent, retention, hash match, service_role only, no personal link) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select * from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"}]'::jsonb)$$) = '42501', 'mpt_recognition_candidates: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select * from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"}]'::jsonb)$$) = '42501', 'mpt_recognition_candidates: authenticated must not execute');
insert into public.web_scans (id, created_at, hexagon_count, results, results_bytes) values
  ('00000000-0000-4000-8000-0000000074f1', now() - interval '10 days',  2, '[{"id":"canvas-fingerprint","label":"c","value":"h1","status":"found"},{"id":"browser","label":"b","value":"Chrome 141","status":"found"}]', 200),  -- consented, in retention, canvas h1
  ('00000000-0000-4000-8000-0000000074f2', now() - interval '10 days',  2, '[{"id":"canvas-fingerprint","label":"c","value":"h1","status":"found"},{"id":"browser","label":"b","value":"Chrome 141","status":"found"}]', 200),  -- same values, linked WITHOUT consent record
  ('00000000-0000-4000-8000-0000000074f3', now() - interval '400 days', 2, '[{"id":"canvas-fingerprint","label":"c","value":"h1","status":"found"},{"id":"browser","label":"b","value":"Chrome 141","status":"found"}]', 200),  -- consented but past 12 months
  ('00000000-0000-4000-8000-0000000074f4', now() - interval '5 days',   2, '[{"id":"canvas-fingerprint","label":"c","value":"h1","status":"found"},{"id":"browser","label":"b","value":"Chrome 141","status":"found"}]', 200),  -- same values, never linked to any contact
  ('00000000-0000-4000-8000-0000000074f5', now() - interval '3 days',   2, '[{"id":"canvas-fingerprint","label":"c","value":"other","status":"found"},{"id":"audio-fingerprint","label":"a","value":"h2","status":"found"}]', 200);  -- consented, audio h2
insert into public.web_scans (id, created_at, hexagon_count, results, results_bytes) values
  ('00000000-0000-4000-8000-0000000074f6', now() - interval '2 days', 2, '[{"id":"canvas-fingerprint","label":"c","value":"h1","status":"found"},{"id":"browser","label":"b","value":"Chrome 141","status":"found"}]', 200);   -- same values, save consent but NO recognise consent
insert into public.web_scan_contacts (web_scan_id, channel, contact_id, save_consent_at, save_consent_version, recognise_consent_at, recognise_consent_version) values
  ('00000000-0000-4000-8000-0000000074f1', 'email', gen_random_uuid(), now(), '2026-10-12-v1', now(), '2026-10-12-v1'),
  ('00000000-0000-4000-8000-0000000074f2', 'email', gen_random_uuid(), null, null, now(), '2026-10-12-v1'),   -- recognise consent but no save consent: not a candidate
  ('00000000-0000-4000-8000-0000000074f3', 'email', gen_random_uuid(), now() - interval '400 days', '2026-10-12-v1', now() - interval '400 days', '2026-10-12-v1'),
  ('00000000-0000-4000-8000-0000000074f5', 'email', gen_random_uuid(), now(), '2026-10-12-v1', now(), '2026-10-12-v1'),
  ('00000000-0000-4000-8000-0000000074f6', 'email', gen_random_uuid(), now(), '2026-10-12-v1', null, null);
set local role service_role;
select pg_temp.assert((select array_agg(right(web_scan_id::text, 2)) from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"}]'::jsonb)) = array['f1'], 'recognition candidates: only the scan with BOTH consents, unexpired, with that hash (not the saved-but-not-recognise-consented, unconsented, expired or unlinked ones)');
select pg_temp.assert((select array_agg(right(web_scan_id::text, 2) order by web_scan_id) from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"},{"id":"audio-fingerprint","value":"h2"}]'::jsonb)) = array['f1','f5'], 'recognition candidates: any of the given hashes can bring a candidate');
select pg_temp.assert((select count(*) from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"nope"}]'::jsonb)) = 0, 'recognition candidates: no shared hash, no candidate');
select pg_temp.assert((select count(*) from public.mpt_recognition_candidates('[]'::jsonb)) = 0 and (select count(*) from public.mpt_recognition_candidates('"x"'::jsonb)) = 0 and (select count(*) from public.mpt_recognition_candidates('[1,2]'::jsonb)) = 0, 'recognition candidates: empty or malformed input returns nothing');
select pg_temp.assert((select count(*) from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"}]'::jsonb, 0)) = 1, 'recognition candidates: the limit is clamped to at least 1');
select pg_temp.assert((select array_agg(column_name::text order by ordinal_position) from information_schema.columns where table_name = 'web_scans' and table_schema = 'public' and column_name in ('id')) is not null
  and (select pg_get_function_result('public.mpt_recognition_candidates(jsonb, integer)'::regprocedure)) = 'TABLE(web_scan_id uuid, scanned_at timestamp with time zone, results jsonb)', 'recognition candidates: returns scan number, time and results only (no contact or user column)');
select pg_temp.assert((select count(*) from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"}]'::jsonb) where right(web_scan_id::text, 2) = 'f6') = 0, 'recognition candidates: a scan saved with the save consent but WITHOUT the recognise consent is NOT a candidate');
select pg_temp.assert((select count(*) from public.mpt_recognition_candidates('[{"id":"canvas-fingerprint","value":"h1"}]'::jsonb) where right(web_scan_id::text, 2) = 'f1') = 1, 'recognition candidates: a scan with the recognise consent is a candidate');
-- reading candidates changes nothing and logs nothing
select pg_temp.assert((select count(*) from public.web_scans where id::text like '00000000-0000-4000-8000-0000000074f%') = 6, 'recognition candidates: read-only, all six scans still there');
reset role;
select pg_temp.assert((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'web_scan_contacts' and column_name in ('recognise_consent_at', 'recognise_consent_version')) = 2, 'web_scan_contacts: has the recognise consent columns (MPC-7494)');
select pg_temp.assert(not has_function_privilege('anon', 'public.mpt_recognition_candidates(jsonb, integer)', 'execute') and not has_function_privilege('authenticated', 'public.mpt_recognition_candidates(jsonb, integer)', 'execute') and has_function_privilege('service_role', 'public.mpt_recognition_candidates(jsonb, integer)', 'execute'), 'mpt_recognition_candidates: grants unchanged, service_role only');

-- ===== MPC-7650: Family Plan households (5-profile cap, owner sees children only, adults private, RLS) =====
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000007650', 'owner@example.test'), ('00000000-0000-4000-8000-000000007651', 'adult@example.test'),
  ('00000000-0000-4000-8000-000000007652', 'child@example.test'), ('00000000-0000-4000-8000-000000007653', 'other@example.test');
insert into public.households (id, owner_user_id) values ('00000000-0000-4000-8000-0000000076a0', '00000000-0000-4000-8000-000000007650');
insert into public.household_members (household_id, user_id, display_name, role, status) values
  ('00000000-0000-4000-8000-0000000076a0', '00000000-0000-4000-8000-000000007650', 'Owner', 'owner', 'active'),
  ('00000000-0000-4000-8000-0000000076a0', '00000000-0000-4000-8000-000000007651', 'Adult', 'adult', 'active'),
  ('00000000-0000-4000-8000-0000000076a0', '00000000-0000-4000-8000-000000007652', 'Child', 'child', 'active');
select pg_temp.assert(public.mpt_household_can_view_reports('00000000-0000-4000-8000-000000007650', '00000000-0000-4000-8000-000000007652'), 'household: the owner can view a child');
select pg_temp.assert(not public.mpt_household_can_view_reports('00000000-0000-4000-8000-000000007650', '00000000-0000-4000-8000-000000007651'), 'household: the owner cannot view another adult');
select pg_temp.assert(not public.mpt_household_can_view_reports('00000000-0000-4000-8000-000000007651', '00000000-0000-4000-8000-000000007650'), 'household: an adult cannot view the owner');
select pg_temp.assert(not public.mpt_household_can_view_reports('00000000-0000-4000-8000-000000007652', '00000000-0000-4000-8000-000000007650'), 'household: a child cannot view the owner');
select pg_temp.assert(public.mpt_household_can_view_reports('00000000-0000-4000-8000-000000007651', '00000000-0000-4000-8000-000000007651'), 'household: anyone can view their own reports');
select pg_temp.assert(not public.mpt_household_can_view_reports('00000000-0000-4000-8000-000000007653', '00000000-0000-4000-8000-000000007652'), 'household: a stranger cannot view a child');
insert into public.household_members (household_id, email, display_name, role) values
  ('00000000-0000-4000-8000-0000000076a0', 'a@example.test', 'A', 'adult'), ('00000000-0000-4000-8000-0000000076a0', 'b@example.test', 'B', 'child');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.household_members (household_id, email, display_name, role) values ('00000000-0000-4000-8000-0000000076a0', 'c@example.test', 'C', 'child')$$) = '23514', 'household: a sixth profile is refused');
update public.household_members set status = 'removed' where email = 'b@example.test';
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.household_members (household_id, email, display_name, role) values ('00000000-0000-4000-8000-0000000076a0', 'c@example.test', 'C', 'child')$$) = '', 'household: removing a profile frees its slot');
select pg_temp.assert(pg_temp.try_as('anon', $$select * from public.household_members$$) = '42501', 'household_members: anon denied');
select pg_temp.assert(pg_temp.try_as('anon', $$select * from public.households$$) = '42501', 'households: anon denied');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000007651","role":"authenticated"}', true);
select pg_temp.assert((select count(*) from public.household_members) = 1, 'household_members: an adult sees only their own row');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000007650","role":"authenticated"}', true);
select pg_temp.assert((select count(*) from public.household_members) = 6, 'household_members: the owner sees every profile in their household');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000007653","role":"authenticated"}', true);
select pg_temp.assert((select count(*) from public.household_members) = 0 and (select count(*) from public.households) = 0, 'household: a stranger sees nothing');
reset role;

-- ===== MPC-7641: channel OSINT daily funnel (counts per platform, service_role only) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_channel_osint_daily(now() - interval '1 day', now())$$) = '42501', 'mpt_channel_osint_daily: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_channel_osint_daily(now() - interval '1 day', now())$$) = '42501', 'mpt_channel_osint_daily: authenticated must not execute');
delete from public.interaction_log;
insert into public.interaction_log (channel, intent, intent_source, response_key, state_before, state_after, trust_before, trust_after, created_at) values
  ('telegram', 'scan',    'rules', 'k', 'new',                   'awaiting_confirmation', 0, 0, '2031-04-02 01:00+00'),
  ('telegram', 'unknown', 'rules', 'k', 'awaiting_confirmation', 'confirmed',             0, 1, '2031-04-02 01:05+00'),
  ('telegram', 'help',    'rules', 'k', 'confirmed',             'confirmed',             1, 1, '2031-04-02 02:00+00'),
  ('x',        'scan',    'qwen',  'k', 'new',                   'new',                   0, 0, '2031-04-02 03:00+00'),
  ('x',        'scan',    'qwen',  'k', 'new',                   'new',                   0, 0, '2031-04-01 03:00+00');   -- outside the window
insert into public.leads (email, utm_source, utm_medium, created_at) values
  ('mpc7641a@example.com', 'LinkedIn', 'channel_osint', '2031-04-02 05:00+00'),
  ('mpc7641b@example.com', 'x',        'email',         '2031-04-02 05:01+00'),                                              -- same platform, other medium: not a channel conversion
  ('mpc7641c@example.com', 'x',        'channel_osint', '2031-04-01 05:00+00');                                              -- outside the window
set local role service_role;
create temp table co as select public.mpt_channel_osint_daily('2031-04-02 00:00+00', '2031-04-03 00:00+00') as j;
select pg_temp.assert((select jsonb_array_length(j->'platforms') = 3 from co), 'channel osint: one row per platform seen (telegram, x, linkedin)');
select pg_temp.assert((select (r->>'dms_received')::int = 3 and (r->>'scan_requests')::int = 1 and (r->>'consents_given')::int = 1 and (r->>'conversions')::int = 0 from co, jsonb_array_elements(j->'platforms') r where r->>'platform' = 'telegram'), 'channel osint: telegram DMs, scan requests, consent (awaiting_confirmation -> confirmed)');
select pg_temp.assert((select (r->>'dms_received')::int = 1 and (r->>'consents_given')::int = 0 from co, jsonb_array_elements(j->'platforms') r where r->>'platform' = 'x'), 'channel osint: x counts only the in-window DM (other days excluded)');
select pg_temp.assert((select (r->>'conversions')::int = 1 and (r->>'dms_received')::int = 0 from co, jsonb_array_elements(j->'platforms') r where r->>'platform' = 'linkedin'), 'channel osint: linkedin conversion counted case-insensitively; other medium and other days excluded');
select pg_temp.assert((select not (j::text ~* '(@|example\.com)') from co), 'channel osint: no email or personal value in the output');
reset role;
-- ===== MPC-7645: referrals (service_role only, one referral per friend, atomic reward capped at 12, no readable address) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.referrals$$) = '42501' and pg_temp.try_as('authenticated', $$select 1 from public.referrals$$) = '42501', 'referrals: anon and authenticated must be denied');
select pg_temp.assert(pg_temp.try_as('service_role', $$select 1 from public.referrals$$) = '' and (select relforcerowsecurity and relrowsecurity from pg_class where oid = 'public.referrals'::regclass), 'referrals: service_role reads; RLS enabled and forced');
select pg_temp.assert(not has_function_privilege('anon', 'public.mpt_complete_referral(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.mpt_complete_referral(uuid)', 'execute') and has_function_privilege('service_role', 'public.mpt_complete_referral(uuid)', 'execute'), 'mpt_complete_referral: service_role only');
select pg_temp.assert(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'referrals' and column_name ilike any (array['email', '%\_email', '%address%'])), 'referrals: no readable email column (hash only)');
insert into public.users (id, email, referral_code) values
  ('00000000-0000-4000-8000-000000007645', 'referrer-7645@example.com', 'ABCDEFGH'),
  ('00000000-0000-4000-8000-000000007646', 'friend-7645@example.com', null),
  ('00000000-0000-4000-8000-000000007647', 'friend2-7645@example.com', null);
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.users (email, referral_code) values ('x-7645@example.com', 'ABCDEFGH')$$) = '23505', 'users.referral_code: unique');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.users (email, referral_code) values ('y-7645@example.com', 'abcdefgh')$$) = '23514' and pg_temp.try_as('service_role', $$insert into public.users (email, referral_code) values ('z-7645@example.com', 'ABCDEF01')$$) = '23514', 'users.referral_code: 8 characters from the unambiguous upper-case alphabet only');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.referrals (referrer_user_id, referee_user_id, status) values ('00000000-0000-4000-8000-000000007645', '00000000-0000-4000-8000-000000007645', 'signed_up')$$) = '23514', 'referrals: nobody can refer themselves');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.referrals (referrer_user_id, status) values ('00000000-0000-4000-8000-000000007645', 'signed_up')$$) = '23514', 'referrals: signed_up needs a referee');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.referrals (referrer_user_id, invitee_hash) values ('00000000-0000-4000-8000-000000007645', 'not-a-hash')$$) = '23514', 'referrals: invitee_hash must be a SHA-256 hex digest');
insert into public.referrals (referrer_user_id, invitee_hash, source) values ('00000000-0000-4000-8000-000000007645', repeat('a', 64), 'invite_email');
select pg_temp.assert(pg_temp.try_as('service_role', format($$insert into public.referrals (referrer_user_id, invitee_hash) values ('00000000-0000-4000-8000-000000007645', %L)$$, repeat('a', 64))) = '23505', 'referrals: the same friend cannot be invited twice by the same person');
insert into public.referrals (referrer_user_id, referee_user_id, status, signed_up_at) values ('00000000-0000-4000-8000-000000007645', '00000000-0000-4000-8000-000000007646', 'signed_up', now());
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.referrals (referrer_user_id, referee_user_id, status) values ('00000000-0000-4000-8000-000000007647', '00000000-0000-4000-8000-000000007646', 'signed_up')$$) = '23505', 'referrals: a friend is referred only once');
set local role service_role;
select pg_temp.assert((select count(*) from public.mpt_complete_referral('00000000-0000-4000-8000-000000007647')) = 0, 'mpt_complete_referral: a friend nobody referred changes nothing');
select pg_temp.assert((select count(*) from public.mpt_complete_referral('00000000-0000-4000-8000-000000007646') where rewarded and pro_months_earned = 1 and referrer_user_id = '00000000-0000-4000-8000-000000007645') = 1, 'mpt_complete_referral: the first completion rewards the referrer one month');
select pg_temp.assert((select count(*) from public.mpt_complete_referral('00000000-0000-4000-8000-000000007646')) = 0 and (select pro_months_earned from public.users where id = '00000000-0000-4000-8000-000000007645') = 1, 'mpt_complete_referral: completing the same friend again rewards nothing (at most once)');
select pg_temp.assert((select status = 'completed' and completed_at is not null and rewarded_at is not null from public.referrals where referee_user_id = '00000000-0000-4000-8000-000000007646'), 'mpt_complete_referral: the row is marked completed and rewarded');
update public.users set pro_months_earned = 12 where id = '00000000-0000-4000-8000-000000007645';
insert into public.referrals (referrer_user_id, referee_user_id, status, signed_up_at) values ('00000000-0000-4000-8000-000000007645', '00000000-0000-4000-8000-000000007647', 'signed_up', now());
select pg_temp.assert((select count(*) from public.mpt_complete_referral('00000000-0000-4000-8000-000000007647') where not rewarded and pro_months_earned = 12) = 1, 'mpt_complete_referral: at the 12-month cap the friend counts as completed but earns nothing');
select pg_temp.assert((select status = 'completed' and rewarded_at is null from public.referrals where referee_user_id = '00000000-0000-4000-8000-000000007647') and (select pro_months_earned from public.users where id = '00000000-0000-4000-8000-000000007645') = 12, 'mpt_complete_referral: capped completion leaves rewarded_at empty and the ledger at 12');
reset role;
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.users set pro_months_earned = 13 where id = '00000000-0000-4000-8000-000000007645'$$) = '23514', 'users.pro_months_earned: never above 12');
select pg_temp.assert((select count(*) from information_schema.columns where table_schema = 'public' and ((table_name = 'users' and column_name = 'referral_block_variant') or (table_name = 'referrals' and column_name = 'invite_variant'))) = 2, 'referral A/B: both variant columns exist');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.users set referral_block_variant = 'nope' where id = '00000000-0000-4000-8000-000000007645'$$) = '23514' and pg_temp.try_as('service_role', $$update public.referrals set invite_variant = 'nope'$$) in ('23514', ''), 'referral A/B: variants are restricted to the known values');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.users set referral_block_variant = 'friend_first' where id = '00000000-0000-4000-8000-000000007645'$$) = '' and pg_temp.try_as('anon', $$select referral_block_variant from public.users$$) = '42501', 'referral A/B: service_role can record a variant, anon cannot read it');
delete from public.users where id = '00000000-0000-4000-8000-000000007646';
select pg_temp.assert((select count(*) from public.referrals where referee_user_id = '00000000-0000-4000-8000-000000007646') = 0, 'referrals: deleting a user (erasure) removes the referral row where they are the friend');
delete from public.users where id = '00000000-0000-4000-8000-000000007645';
select pg_temp.assert((select count(*) from public.referrals where referrer_user_id = '00000000-0000-4000-8000-000000007645') = 0, 'referrals: deleting a user removes the referral rows where they are the referrer');

-- ===== MPC-7628: X OAuth token store (credentials, service_role only) =====
select pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = 'public.mpt_x_oauth_tokens'::regclass), 'mpt_x_oauth_tokens: RLS enabled and forced');
select pg_temp.assert(pg_temp.try_as('service_role', $$select 1 from public.mpt_x_oauth_tokens$$) = '', 'mpt_x_oauth_tokens: service_role can read');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.mpt_x_oauth_tokens$$) = '42501', 'mpt_x_oauth_tokens: anon cannot read');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.mpt_x_oauth_tokens$$) = '42501', 'mpt_x_oauth_tokens: authenticated cannot read');

-- ===== MPC-7628: social activity feed (X people who follow / DM / like / share us; no message text) =====
select pg_temp.assert((select bool_and(relforcerowsecurity and relrowsecurity) from pg_class where oid in ('public.social_contacts'::regclass, 'public.social_events'::regclass)), 'social_*: RLS enabled and forced');
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.social_contacts$$) = '42501' and pg_temp.try_as('authenticated', $$select 1 from public.social_events$$) = '42501', 'social_*: anon and authenticated cannot read');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_social_touch('x','1','a','dm')$$) = '42501', 'mpt_social_touch: anon cannot call it');
set local role service_role;
select public.mpt_social_touch('x', '777001', 'alice_99', 'dm', true);
select public.mpt_social_touch('x', '777001', null, 'follow');
select public.mpt_social_touch('x', '777002', 'bob', 'like');
select pg_temp.assert((select event_count = 2 and handle = 'alice_99' and follows_us from public.social_contacts where platform_user_id = '777001'), 'mpt_social_touch: one contact per user, counts events, keeps the handle and follows_us when a later event has none');
select pg_temp.assert((select count(*) from public.social_events e join public.social_contacts c on c.id = e.contact_id where c.platform_user_id = '777001') = 2, 'mpt_social_touch: one event row per call');
select pg_temp.assert((select hubspot_synced_at is null from public.social_contacts where platform_user_id = '777001'), 'mpt_social_touch: new activity marks the contact as needing a HubSpot sync');
reset role;
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_social_touch('x','1','a','nonsense')$$) = '22023', 'mpt_social_touch: unknown event types are refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_social_touch('X!','1','a','dm')$$) = '23514', 'social_contacts: platform must be a lower-case slug');
-- CK-8502: mpt_social_record is idempotent per platform event, order-safe, and keeps the same erase path
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_social_record('x','1','a','dm')$$) = '42501', 'mpt_social_record: anon cannot call it');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_social_record('x','1','a','nonsense')$$) = '22023', 'mpt_social_record: unknown event types are refused');
set local role service_role;
select public.mpt_social_record('x', '777100', 'carol', 'follow', true, 'follow:777100:1000', now() - interval '1 hour', null);
select pg_temp.assert((select (public.mpt_social_record('x', '777100', 'carol', 'follow', true, 'follow:777100:1000', now() - interval '1 hour', null))->>'duplicate' = 'true'), 'mpt_social_record: the same platform event twice reports duplicate');
select pg_temp.assert((select event_count = 1 and follows_us from public.social_contacts where platform_user_id = '777100') and (select count(*) from public.social_events e join public.social_contacts c on c.id = e.contact_id where c.platform_user_id = '777100') = 1, 'mpt_social_record: a redelivery adds no event row and no count');
select public.mpt_social_record('x', '777100', null, 'mention', null, 'mention:t1', now() - interval '3 hours', 't1');
select pg_temp.assert((select event_count = 2 and handle = 'carol' and last_seen_at > now() - interval '90 minutes' from public.social_contacts where platform_user_id = '777100'), 'mpt_social_record: a late (older) event is counted but never moves last_seen_at back; the handle is kept');
select pg_temp.assert((select source_ref = 't1' and occurred_at is not null from public.social_events where event_key = 'mention:t1'), 'mpt_social_record: stores the platform timestamp and the post id it relates to');
select pg_temp.assert((select (public.mpt_social_record('x', '777101', 'dave', 'follow', true, 'follow:777101:1000', null, null))->>'duplicate' = 'false'), 'mpt_social_record: the same key for a different person is a different event');
select pg_temp.assert(public.mpt_social_record('x', '777100', null, 'dm') ->> 'duplicate' = 'false' and public.mpt_social_record('x', '777100', null, 'dm') ->> 'duplicate' = 'false', 'mpt_social_record: with no event key it behaves like mpt_social_touch (nothing to deduplicate on)');
select public.mpt_social_record('x', '777100', null, 'dm', null, 'dm:1', null, null, '{"x.message_text":"hi","x.screen_name":"carol"}'::jsonb);
select pg_temp.assert((select data->>'x.message_text' = 'hi' from public.social_events where event_key = 'dm:1'), 'mpt_social_record: stores the hexagon values sent with the event');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_social_record('x','777100',null,'dm',null,'dm:2',null,null,'[1]'::jsonb)$$) = '23514', 'mpt_social_record: data must be a JSON object');
select pg_temp.assert(pg_temp.try_as('service_role', format($f$select public.mpt_social_record('x','777100',null,'dm',null,'dm:3',null,null,jsonb_build_object('k', %L))$f$, repeat('a', 5000))) = '23514', 'mpt_social_record: data is capped at 4 kB');
select pg_temp.assert(public.mpt_erase_social_contact('x', '777100') = 1 and public.mpt_erase_social_contact('x', '777101') = 1, 'mpt_social_record: erase removes the contact; events cascade');
select pg_temp.assert((select count(*) from public.social_events where event_key in ('follow:777100:1000','mention:t1','follow:777101:1000','dm:1')) = 0, 'mpt_social_record: no event survives an erase');
-- Telegram capture is kept until the person asks for deletion (no expiry); other platforms 2 years
select public.mpt_social_record('telegram', '777300', 'tg_user', 'dm', null, 'tg:1', null, null, '{"tg.message_text":"hi"}'::jsonb);
select public.mpt_social_record('x', '777301', 'x_user', 'dm', null, 'dm:9', null, null);
select pg_temp.assert((select retain_until is null from public.social_contacts where platform = 'telegram' and platform_user_id = '777300'), 'mpt_social_record: a Telegram contact has no expiry');
select pg_temp.assert((select retain_until between now() + interval '729 days' and now() + interval '731 days' from public.social_contacts where platform = 'x' and platform_user_id = '777301'), 'mpt_social_record: other platforms keep 2 years');
select pg_temp.assert(public.mpt_purge_expired_social_contacts() = 0 and (select count(*) from public.social_contacts where platform_user_id = '777300') = 1, 'mpt_social_record: the purge never removes a Telegram contact');
select pg_temp.assert(public.mpt_erase_social_contact('telegram', '777300') = 1, 'mpt_social_record: erase on request removes the Telegram contact');
select pg_temp.assert((select count(*) from public.social_events where event_key = 'tg:1') = 0, 'mpt_social_record: erase on request also removes its captured message');
select pg_temp.assert(public.mpt_erase_social_contact('x', '777301') = 1, 'mpt_social_record: erase removes the X test contact');
reset role;
set local role service_role;
select pg_temp.assert(public.mpt_erase_social_contact('x', '777001') = 1, 'mpt_erase_social_contact: returns the number of contacts removed');
select pg_temp.assert((select count(*) from public.social_contacts where platform_user_id = '777001') = 0 and (select count(*) from public.social_events) = 1, 'mpt_erase_social_contact: removes the contact and its events, others stay');
update public.social_contacts set retain_until = now() - interval '1 day' where platform_user_id = '777002';
select pg_temp.assert(public.mpt_purge_expired_social_contacts() = 1, 'mpt_purge_expired_social_contacts: returns the number removed');
select pg_temp.assert((select count(*) from public.social_contacts) = 0, 'mpt_purge_expired_social_contacts: removes expired contacts');
reset role;

-- ===== MPC-7502: plans (pricing source of truth) =====
select pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = 'public.plans'::regclass), 'plans: RLS enabled and forced');
select pg_temp.assert((select count(*) = 5 and string_agg(slug || ':' || monthly_price_cents, ',' order by sort_order) = 'free:0,basic:799,pro:1499,executive:4999,removal:0' from public.plans), 'plans: seeded with the four approved tiers and prices, plus the per-case removal row (MPC-11660)');
select pg_temp.assert(pg_temp.try_as('anon', $$select slug, name, monthly_price_cents, scans_label, sort_order from public.plans$$) = '', 'plans: anon can read the public columns');
select pg_temp.assert(pg_temp.try_as('anon', $$select stripe_price_id from public.plans$$) = '42501', 'plans: anon cannot read stripe_price_id');
select pg_temp.assert(pg_temp.try_as('anon', $$select * from public.plans$$) = '42501', 'plans: anon select * is denied (stripe_price_id is not granted)');
select pg_temp.assert(pg_temp.try_as('anon', $$update public.plans set monthly_price_cents = 1$$) = '42501', 'plans: anon cannot update');
select pg_temp.assert(pg_temp.try_as('authenticated', $$insert into public.plans (slug, name, monthly_price_cents, scans_label, sort_order) values ('x','X',1,'x',99)$$) = '42501', 'plans: authenticated cannot insert');
set local role service_role;
update public.plans set active = false where slug = 'executive';
reset role;
set local role anon;
select pg_temp.assert((select count(*) from public.plans) = 4, 'plans: anon sees active plans only');
reset role;
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, scans_label, sort_order) values ('Bad Slug','X',1,'x',98)$$) = '23514', 'plans: slug must be a lower-case slug');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.plans (slug, name, monthly_price_cents, scans_label, sort_order) values ('neg','X',-1,'x',97)$$) = '23514', 'plans: price cannot be negative');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.plans set stripe_price_id = 'price_abc123' where slug = 'free'$$) = '23514', 'plans: the free plan cannot have a Stripe price');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.plans set stripe_price_id = 'not-a-price' where slug = 'pro'$$) = '23514', 'plans: stripe_price_id must look like price_...');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.plans set stripe_price_id = 'price_1AbC' where slug = 'pro'$$) = '', 'plans: a paid plan can hold a Stripe price id');

-- ===== Telegram event log (probe reader, mode "on" only) =====
select pg_temp.assert((select relforcerowsecurity and relrowsecurity from pg_class where oid = 'public.telegram_event_log'::regclass), 'telegram_event_log: RLS enabled and forced');
select pg_temp.assert(pg_temp.try_as('anon', $$select id from public.telegram_event_log$$) = '42501', 'telegram_event_log: anon cannot read');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select id from public.telegram_event_log$$) = '42501', 'telegram_event_log: authenticated cannot read');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.telegram_event_log (direction, kind, sender_id, chat_id, session_id, payload) values ('sideways','x','1','1','1:1:1','{}')$$) = '23514', 'telegram_event_log: direction must be in, out or brain');
set local role service_role;
-- The same (direction, update_id, kind) inserted twice with ON CONFLICT DO NOTHING (what the Worker sends) leaves one row.
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload) values ('in', 'message', '111', '111', 9001, '111:111:1', '{"n":1}') on conflict do nothing;
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload) values ('in', 'message', '111', '111', 9001, '111:111:1', '{"n":2}') on conflict do nothing;
select pg_temp.assert((select count(*) from public.telegram_event_log where direction = 'in' and update_id = 9001 and kind = 'message') = 1, 'telegram_event_log: the same update_id inserted twice with ON CONFLICT DO NOTHING is stored once');
select pg_temp.assert((select payload->>'n' from public.telegram_event_log where update_id = 9001) = '1', 'telegram_event_log: the first row wins');
-- A different direction or kind for the same update_id is a different event (a failed decision does not block the retry's decision).
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload) values ('brain', 'decision_unavailable', '111', '111', 9001, '111:111:1', '{}') on conflict do nothing;
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload) values ('brain', 'core-brain', '111', '111', 9001, '111:111:1', '{}') on conflict do nothing;
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload) values ('out', 'sendMessage', '111', '111', 9001, '111:111:1', '{}') on conflict do nothing;
select pg_temp.assert((select count(*) from public.telegram_event_log where update_id = 9001) = 4, 'telegram_event_log: different direction or kind for one update_id are separate rows');
-- Rows with no update_id are never deduplicated.
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, session_id, payload) values ('out', 'sendMessage', '111', '111', '111:111:1', '{}') on conflict do nothing;
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, session_id, payload) values ('out', 'sendMessage', '111', '111', '111:111:1', '{}') on conflict do nothing;
select pg_temp.assert((select count(*) from public.telegram_event_log where update_id is null) = 2, 'telegram_event_log: rows without an update_id are not deduplicated');
-- Purge removes expired rows only; expires_at null means "forever".
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload, expires_at) values ('in', 'message', '111', '111', 9002, '111:111:1', '{}', now() - interval '1 day');
insert into public.telegram_event_log (direction, kind, sender_id, chat_id, update_id, session_id, payload, expires_at) values ('in', 'message', '111', '111', 9003, '111:111:1', '{}', now() + interval '1 day');
select pg_temp.assert(public.mpt_purge_expired_telegram_event_log() = 1, 'mpt_purge_expired_telegram_event_log: removes only the expired row');
select pg_temp.assert((select count(*) from public.telegram_event_log where update_id in (9002, 9003)) = 1 and (select count(*) from public.telegram_event_log where update_id = 9001) = 4, 'mpt_purge_expired_telegram_event_log: keeps unexpired and never-expiring rows');
reset role;

-- ===== HITL interactions + tuning log =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.mpt_hexagon_interactions$$) = '42501', 'hitl: anon cannot read interactions');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.osint_engine_tuning_log$$) = '42501', 'hitl: authenticated cannot read the tuning log');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_interactions (scan_session_id, hexagon_id, user_action) values ('s','h','maybe')$$) = '23514', 'hitl: user_action check constraint');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.osint_engine_tuning_log (hexagon_id, osint_source, action_type) values ('h','HIBP','other')$$) = '23514', 'hitl: action_type check constraint');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_interactions (scan_session_id, hexagon_id, user_action, original_confidence_score) values ('s','h','disputed',1.5)$$) = '23514', 'hitl: confidence must be 0..1');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_interactions (scan_session_id, hexagon_id, user_action, osint_source) values ('s','h','disputed','spam_registry')$$) = '', 'hitl: service_role can insert an interaction');

-- ===== MPC-7915 learning events, config, proposals =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.mpt_hexagon_events$$) = '42501', 'learning: anon cannot read events');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.confidence_proposals$$) = '42501', 'learning: authenticated cannot read proposals');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.rollup_and_purge_hexagon_events()$$) = '42501', 'learning: anon cannot run the purge');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id) values ('shown', 'abcdefghijklmnop', 'w1', 'location')$$) = '', 'learning: service_role can insert a shown event');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id) values ('shown', 'abcdefghijklmnop', 'w1', 'location')$$) = '23505', 'learning: a repeat shown for the same person, tile and window is ignored (unique)');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id) values ('answer', 'abcdefghijklmnop', 'w1', 'location')$$) = '23514', 'learning: an answer event needs an answer');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('shown', 'qrstuvwxyz012345', 'w1', 'location', 'yes_me')$$) = '23514', 'learning: a shown event cannot carry an answer');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'abcdefghijklmnop', 'w1', 'location', 'maybe')$$) = '23514', 'learning: answer must be one of the four');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id) values ('shown', 'short', 'w1', 'location')$$) = '23514', 'learning: person_key must look like a random id');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'abcdefghijklmnop', 'w1', 'location', 'not_me')$$) = '', 'learning: service_role can insert an answer');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, confidence_at_display) values ('shown', 'zyxwvutsrqponmlk', 'w1', 'location', 1.5)$$) = '23514', 'learning: confidence at display must be 0..1');
-- CK-8492: an answer links to its shown event, expires after 24 hours, and an exact replay is ignored
select pg_temp.assert((select shown_event_id from public.mpt_hexagon_events where event_type = 'answer' and person_key = 'abcdefghijklmnop') = (select id from public.mpt_hexagon_events where event_type = 'shown' and person_key = 'abcdefghijklmnop'), 'learning: an answer is linked to the shown event it answers');
select pg_temp.assert((select shown_event_id from public.mpt_hexagon_events where event_type = 'shown' and person_key = 'abcdefghijklmnop') is null, 'learning: a shown event has no link');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'abcdefghijklmnop', 'w1', 'location', 'not_me')$$) = '23505', 'learning: replaying the same answer for the same tile and window is ignored (unique)');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'abcdefghijklmnop', 'w1', 'location', 'yes_me')$$) = '', 'learning: a changed answer is still kept');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'neverShownPerson01', 'w1', 'location', 'yes_me')$$) = '23514', 'learning: an answer with no shown event is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'abcdefghijklmnop', 'w2', 'location', 'yes_me')$$) = '23514', 'learning: an answer for a different scan window than the one shown is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer) values ('answer', 'abcdefghijklmnop', 'w1', 'isp', 'yes_me')$$) = '23514', 'learning: an answer about a tile that was not shown is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer, created_at) values ('answer', 'abcdefghijklmnop', 'w1', 'location', 'disputed', now() + interval '25 hours')$$) = '23514', 'learning: an answer more than 24 hours after the shown event is expired and refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer, created_at) values ('answer', 'abcdefghijklmnop', 'w1', 'location', 'kept', now() - interval '1 hour')$$) = '23514', 'learning: an answer dated before its shown event is refused');
select pg_temp.assert((select count(*) from public.confidence_config where active) = 1 and (select version from public.confidence_config where active) = 0, 'learning: exactly one active config and it is version 0 (the registry numbers)');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.confidence_config (version, active, created_by) values (1, true, 'chris')$$) = '23505', 'learning: a second active config is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.confidence_proposals (hexagon_id, source, basis, current_value, proposed_value, interval_low, interval_high, responders, response_rate, config_version) values ('location','web-scan','accuracy',0.95,0.5,0.4,0.6,29,0.3,0)$$) = '23514', 'learning: a proposal needs at least 30 responders');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.confidence_proposals (hexagon_id, source, basis, current_value, proposed_value, interval_low, interval_high, responders, response_rate, config_version) values ('location','web-scan','accuracy',0.95,0.5,0.4,0.6,40,0.3,0)$$) = '', 'learning: service_role can insert a proposal (status proposed)');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.confidence_proposals set status = 'approved'$$) = '23514', 'learning: approving needs a named decider');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.confidence_proposals set status = 'approved', decided_by = 'chris', decided_at = now()$$) = '', 'learning: a named human can approve');
-- rollup: three people shown, two answered (one changed their answer), one old row set; nothing newer is touched
insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, created_at) values
  ('shown','oldpersonaaaaaaaa','w9','isp', now() - interval '100 days'), ('shown','oldpersonbbbbbbbb','w9','isp', now() - interval '100 days'), ('shown','oldpersonccccccccc','w9','isp', now() - interval '100 days'),
  ('shown','newpersonaaaaaaaa','w9','isp', now());
insert into public.mpt_hexagon_events (event_type, person_key, scan_window, hexagon_id, answer, created_at) values
  ('answer','oldpersonaaaaaaaa','w9','isp','not_me', now() - interval '100 days'),
  ('answer','oldpersonaaaaaaaa','w9','isp','yes_me', now() - interval '99 days'),
  ('answer','oldpersonbbbbbbbb','w9','isp','yes_me', now() - interval '100 days');
select pg_temp.assert(public.rollup_and_purge_hexagon_events() = 6, 'learning: the purge deletes only the old raw rows (3 shown + 3 answers)');
select pg_temp.assert((select count(*) from public.mpt_hexagon_events where hexagon_id = 'isp') = 1, 'learning: a recent row survives the purge');
select pg_temp.assert((select shown_people from public.mpt_hexagon_event_rollups where hexagon_id = 'isp') = 3 and (select not_me from public.mpt_hexagon_event_rollups where hexagon_id = 'isp') = 1 and (select yes_me from public.mpt_hexagon_event_rollups where hexagon_id = 'isp') = 1, 'learning: the rollup counts 3 shown and each person''s first answer once (a change of mind is not double counted)');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.rollup_and_purge_hexagon_events(interval '1 hour')$$) = 'P0001', 'learning: retention under one day is refused');
-- MPC-7471-F3: a per-submit key on the report request
insert into public.users (id, email) values ('44444444-4444-4444-4444-444444444444', 'f3@example.com');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.scans (id, user_id, email_scanned, request_id) values ('33333333-3333-3333-3333-333333333331', '44444444-4444-4444-4444-444444444444', 'f3@example.com', '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f')$$) = '', 'F3: a report request can carry a request_id');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.scans (id, user_id, email_scanned, request_id) values ('33333333-3333-3333-3333-333333333332', '44444444-4444-4444-4444-444444444444', 'f3b@example.com', '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f')$$) = '23505', 'F3: the same request_id cannot create a second report request (unique)');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.scans (id, user_id, email_scanned) values ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'f3c@example.com')$$) = '' and pg_temp.try_as('service_role', $$insert into public.scans (id, user_id, email_scanned) values ('33333333-3333-3333-3333-333333333334', '44444444-4444-4444-4444-444444444444', 'f3d@example.com')$$) = '', 'F3: requests without a key are unaffected (many nulls allowed)');
select pg_temp.assert(pg_temp.try_as('anon', $$select request_id from public.scans$$) = '42501', 'F3: anon cannot read request_id');


-- ===== CK-8493 learning decisions: immutable header, append-only events, approval controls =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.learning_decisions$$) = '42501', 'decisions: anon cannot read');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.learning_decision_events$$) = '42501', 'decisions: authenticated cannot read');
select pg_temp.assert((select relforcerowsecurity from pg_class where oid = 'public.learning_decisions'::regclass) and (select relforcerowsecurity from pg_class where oid = 'public.learning_decision_events'::regclass), 'decisions: RLS forced');
insert into public.learning_decisions (id, owner, hypothesis, target_kind, hexagon_id, source, tile_kind, baseline, proposed_from, proposed_to, bound_min, bound_max, guardrails, evidence, primary_approver, second_approver_required, next_outcome_check_due, policy_version, rules_version)
values ('00000000-0000-4000-8000-000000000001', 'chris', 'SYNTHETIC: showing 0.25 instead of 0.95 matches what people say', 'confidence', 'location', 'web-scan', 'our_guess', '{"responders":60}', 0.95, 0.25, 0.25, 0.95, '[{"name":"honesty","description":"no stronger claim than the data"}]', '{"basis":"accuracy"}', 'chris', false, now() + interval '14 days', 'p1', 'r1'),
       ('00000000-0000-4000-8000-000000000002', 'chris', 'SYNTHETIC: dispute threshold', 'dispute_threshold', 'cookies-status', 'web-scan', 'needs_fixing', '{"responders":60}', 0.8, 0.7, 0.7, 0.8, '[{"name":"honesty","description":"x"}]', '{"basis":"dispute"}', 'chris', true, now() + interval '14 days', 'p1', 'r1');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decisions (owner, hypothesis, target_kind, hexagon_id, source, baseline, proposed_from, proposed_to, bound_min, bound_max, guardrails, evidence, primary_approver, second_approver_required, next_outcome_check_due, policy_version, rules_version) values ('chris','h','confidence','location','web-scan','{}',0.9,0.99,0.5,0.95,'[{"name":"g","description":"d"}]','{}','chris',false,now()+interval '1 day','p','r')$$) = '23514', 'decisions: a change outside its bounds is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decisions (owner, hypothesis, target_kind, hexagon_id, source, baseline, proposed_from, proposed_to, bound_min, bound_max, guardrails, evidence, primary_approver, second_approver_required, next_outcome_check_due, policy_version, rules_version) values ('chris','h','confidence','location','web-scan','{}',0.9,0.8,0.5,0.95,'[]','{}','chris',false,now()+interval '1 day','p','r')$$) = '23514', 'decisions: at least one guardrail is required');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decisions (owner, hypothesis, target_kind, hexagon_id, source, baseline, proposed_from, proposed_to, bound_min, bound_max, guardrails, evidence, primary_approver, second_approver_required, next_outcome_check_due, policy_version, rules_version) values ('chris','h','confidence','location','web-scan','{"person_key":"abc"}',0.9,0.8,0.5,0.95,'[{"name":"g","description":"d"}]','{}','chris',false,now()+interval '1 day','p','r')$$) = '23514', 'decisions: a person key can never be part of the stored baseline');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.learning_decisions set owner = 'someone'$$) = '42501', 'decisions: service_role cannot edit a header (privilege)');
select pg_temp.assert(pg_temp.try_as('postgres', $$update public.learning_decisions set owner = 'someone'$$) = 'P0001', 'decisions: even a privileged role cannot edit a header (trigger)');
select pg_temp.assert(pg_temp.try_as('service_role', $$delete from public.learning_decisions$$) = '42501', 'decisions: service_role cannot delete a header');
-- decision 1: no approval -> cannot implement; then the full change path
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','implemented','claude','{"configVersion":1}')$$) = 'P0001', 'decisions: cannot implement before any decision');
insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','decided','chris','{"decision":"change","reason":"SYNTHETIC interval excludes 0.95"}');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','decided','chris','{"decision":"keep","reason":"again"}')$$) = '23505', 'decisions: a decision is recorded once');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','implemented','claude','{"configVersion":1}')$$) = 'P0001', 'decisions: cannot implement without the primary approver');
insert into public.learning_decision_events (decision_id, kind, actor) values ('00000000-0000-4000-8000-000000000001','approved','chris');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decision_events (decision_id, kind, actor) values ('00000000-0000-4000-8000-000000000001','approved','CHRIS')$$) = '23505', 'decisions: one approval per person');
insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','implemented','chris','{"configVersion":1}');
insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','outcome_checked','claude','{"result":"insufficient_evidence","causal":false}');
insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000001','rolled_back','chris','{"toConfigVersion":0,"reason":"SYNTHETIC rollback"}');
select pg_temp.assert((select count(*) from public.learning_decision_events where decision_id = '00000000-0000-4000-8000-000000000001') = 5, 'decisions: the chain decided, approved, implemented, checked, rolled back is stored');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.learning_decision_events set actor = 'x'$$) = '42501', 'decisions: service_role cannot edit an event (privilege)');
select pg_temp.assert(pg_temp.try_as('postgres', $$update public.learning_decision_events set actor = 'x'$$) = 'P0001', 'decisions: even a privileged role cannot edit an event (trigger)');
select pg_temp.assert(pg_temp.try_as('service_role', $$delete from public.learning_decision_events$$) = '42501', 'decisions: events are never deleted');
-- decision 2: the dispute threshold needs a second, different approver
insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000002','decided','chris','{"decision":"change","reason":"SYNTHETIC"}');
insert into public.learning_decision_events (decision_id, kind, actor) values ('00000000-0000-4000-8000-000000000002','approved','chris');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000002','implemented','chris','{"configVersion":2}')$$) = 'P0001', 'decisions: the 80% threshold cannot be implemented on Chris''s approval alone');
insert into public.learning_decision_events (decision_id, kind, actor) values ('00000000-0000-4000-8000-000000000002','approved','second-approver-synthetic');
insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000002','rejected','chris','{"reason":"SYNTHETIC changed mind"}');
select pg_temp.assert(pg_temp.try_as('service_role', $$insert into public.learning_decision_events (decision_id, kind, actor, payload) values ('00000000-0000-4000-8000-000000000002','implemented','chris','{"configVersion":2}')$$) = 'P0001', 'decisions: nothing follows a rejection');
select pg_temp.assert((select count(*) from public.mpt_hexagon_events where hexagon_id in ('cookies-status')) = 0, 'decisions: raw observations were never touched');


-- ===== CK-8503: scan delivery receipts and atomic one-scan-per-window =====
reset role;
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_request_scan(gen_random_uuid(), 'a@example.com')$$) = '42501', 'mpt_request_scan: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_request_scan(gen_random_uuid(), 'a@example.com')$$) = '42501', 'mpt_request_scan: authenticated must not execute');
select pg_temp.assert(pg_temp.try_as('anon', $$select public.mpt_record_email_receipt('m', 'delivered')$$) = '42501', 'mpt_record_email_receipt: anon must not execute');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_record_email_receipt('m', 'delivered')$$) = '42501', 'mpt_record_email_receipt: authenticated must not execute');
insert into public.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'ck8503-a@example.com'), ('00000000-0000-4000-8000-0000000000a2', 'ck8503-b@example.com');
set local role service_role;
create temp table ck8503_r (n int, scan_id uuid, dup boolean) on commit drop;
grant all on ck8503_r to service_role;
insert into ck8503_r select 1, scan_id, duplicate from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a1', 'ck8503-a@example.com');
insert into ck8503_r select 2, scan_id, duplicate from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a1', 'ck8503-a@example.com');
insert into ck8503_r select 3, scan_id, duplicate from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a2', 'ck8503-b@example.com');
select pg_temp.assert((select dup from ck8503_r where n = 1) = false and (select dup from ck8503_r where n = 2) = true, 'mpt_request_scan: the first call creates a scan, the second inside the window is a duplicate');
select pg_temp.assert((select scan_id from ck8503_r where n = 1) = (select scan_id from ck8503_r where n = 2), 'mpt_request_scan: the duplicate returns the existing scan id');
select pg_temp.assert((select dup from ck8503_r where n = 3) = false and (select count(*) from public.scans where user_id in ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-0000000000a2')) = 2, 'mpt_request_scan: another user is unaffected; two scans exist in total');
select pg_temp.assert((select report_status from public.scans where id = (select scan_id from ck8503_r where n = 1)) = 'pending' and (select source from public.scans where id = (select scan_id from ck8503_r where n = 1)) = 'web_scan' and (select report_attempts from public.scans where id = (select scan_id from ck8503_r where n = 1)) = 0, 'mpt_request_scan: the new scan is a pending web_scan with no attempts');
update public.scans set created_at = now() - interval '25 hours' where id = (select scan_id from ck8503_r where n = 1);
select pg_temp.assert((select duplicate from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a1', 'ck8503-a@example.com')) = false, 'mpt_request_scan: a scan older than 24h does not block a new one');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_request_scan(gen_random_uuid(), 'x@example.com', p_window => interval '30 days')$$) = '22023', 'mpt_request_scan: a window over 7 days is refused');
-- MPC-7471-F3 interplay: the existing scan's request_id comes back, so the Worker can tell a visitor's own retry from someone else
insert into public.users (id, email) values ('00000000-0000-4000-8000-0000000000a3', 'ck8503-c@example.com');
create temp table ck8503_q (n int, scan_id uuid, dup boolean, rid text) on commit drop;
grant all on ck8503_q to service_role;
insert into ck8503_q select 1, scan_id, duplicate, request_id from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a3', 'ck8503-c@example.com', '11111111-1111-4111-8111-111111111111');
insert into ck8503_q select 2, scan_id, duplicate, request_id from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a3', 'ck8503-c@example.com', '11111111-1111-4111-8111-111111111111');
insert into ck8503_q select 3, scan_id, duplicate, request_id from public.mpt_request_scan('00000000-0000-4000-8000-0000000000a3', 'ck8503-c@example.com', '22222222-2222-4222-8222-222222222222');
select pg_temp.assert((select dup from ck8503_q where n = 1) = false and (select rid from ck8503_q where n = 1) = '11111111-1111-4111-8111-111111111111', 'mpt_request_scan: a new scan stores the supplied request_id and returns it');
select pg_temp.assert((select dup from ck8503_q where n = 2) = true and (select rid from ck8503_q where n = 2) = '11111111-1111-4111-8111-111111111111' and (select scan_id from ck8503_q where n = 2) = (select scan_id from ck8503_q where n = 1), 'mpt_request_scan: the same request again is a duplicate and returns the ORIGINAL scan and request_id (a retry)');
select pg_temp.assert((select dup from ck8503_q where n = 3) = true and (select rid from ck8503_q where n = 3) = '11111111-1111-4111-8111-111111111111', 'mpt_request_scan: a different request_id inside the window is a duplicate and gets the ORIGINAL request_id back (someone else, not a retry)');
select pg_temp.assert((select count(*) from public.scans where user_id = '00000000-0000-4000-8000-0000000000a3') = 1, 'mpt_request_scan: one scan for that user');
-- receipts: ranked, monotonic, matched by provider message id only
update public.scans set resend_message_id = 'msg_ck8503_a', report_status = 'sent' where id = (select scan_id from ck8503_r where n = 3);
select pg_temp.assert(public.mpt_record_email_receipt('msg_ck8503_a', 'delivered', now()) = 1, 'receipt: delivered updates the matching scan (1 row)');
select pg_temp.assert((select delivery_status from public.scans where resend_message_id = 'msg_ck8503_a') = 'delivered', 'receipt: delivered is recorded against the matching message id');
select pg_temp.assert(public.mpt_record_email_receipt('msg_ck8503_a', 'delivery_delayed', now()) = 0, 'receipt: a late "delayed" event changes nothing');
select pg_temp.assert((select delivery_status from public.scans where resend_message_id = 'msg_ck8503_a') = 'delivered', 'receipt: a late "delayed" event cannot move delivered backwards');
select pg_temp.assert(public.mpt_record_email_receipt('msg_ck8503_a', 'delivered', now()) = 0, 'receipt: the same event twice changes nothing');
select pg_temp.assert(public.mpt_record_email_receipt('msg_ck8503_a', 'complained', now()) = 1, 'receipt: a complaint after delivery updates the scan');
select pg_temp.assert((select delivery_status from public.scans where resend_message_id = 'msg_ck8503_a') = 'complained', 'receipt: a complaint after delivery is recorded');
select pg_temp.assert(public.mpt_record_email_receipt('msg_unknown', 'delivered', now()) = 0, 'receipt: an unknown message id changes nothing');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_record_email_receipt('msg_ck8503_a', 'opened')$$) = '22023', 'receipt: an unknown status is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$update public.scans set delivery_status = 'nonsense' where resend_message_id = 'msg_ck8503_a'$$) = '23514', 'receipt: the table itself rejects a status outside the list');
-- ===== MPC-7555: one opt-out record. Setting users.email_opt_out_at records the suppression hash, whoever writes it =====
insert into public.users (email) values ('optout-trigger@example.com'), ('optout-update@example.com');
select pg_temp.assert(not exists (select 1 from public.email_suppressions where email_hash = encode(sha256(convert_to('optout-trigger@example.com', 'UTF8')), 'hex')), 'one opt-out: no suppression while the user has not opted out');
update public.users set email_opt_out_at = now() where email = 'optout-update@example.com';
select pg_temp.assert(exists (select 1 from public.email_suppressions where email_hash = encode(sha256(convert_to('optout-update@example.com', 'UTF8')), 'hex')), 'one opt-out: users.email_opt_out_at update records the suppression hash');
insert into public.users (email, email_opt_out_at) values ('Optout-Insert@Example.com ', now());
select pg_temp.assert(exists (select 1 from public.email_suppressions where email_hash = encode(sha256(convert_to('optout-insert@example.com', 'UTF8')), 'hex') and source = 'users_opt_out'), 'one opt-out: insert with an opt-out records the hash of the lower-cased, trimmed address');
update public.users set email_opt_out_at = now() where email = 'optout-update@example.com';
select pg_temp.assert((select count(*) from public.email_suppressions where email_hash = encode(sha256(convert_to('optout-update@example.com', 'UTF8')), 'hex')) = 1, 'one opt-out: a repeat opt-out keeps exactly one record');

-- ===== MPC-7556: email_sends, events and per-type counts =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.email_sends$$) = '42501', 'email_sends: anon must not read');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select public.mpt_record_email_event('x', 'delivered')$$) = '42501', 'email_sends: authenticated must not call the event function');
insert into public.email_sends (provider_message_id, email_type) values ('m_report', 'report'), ('m_follow', 'followup'), ('m_conf', 'confirm'), ('m_hard', 'followup'), ('m_soft', 'followup'), ('m_test', 'report');
update public.email_sends set is_test = true where provider_message_id = 'm_test';
select pg_temp.assert(public.mpt_record_email_event('m_report', 'delivered') = 1, 'event: delivered recorded');
select pg_temp.assert(public.mpt_record_email_event('m_report', 'sent') = 0, 'event: a late "sent" cannot move delivered backwards');
select pg_temp.assert(public.mpt_record_email_event('m_report', 'delivered') = 0, 'event: a repeated event changes nothing');
select pg_temp.assert(public.mpt_record_email_event('m_hard', 'bounced', now(), 'permanent') = 1, 'event: a permanent bounce is recorded');
select pg_temp.assert((select bounce_type from public.email_sends where provider_message_id = 'm_hard') = 'permanent', 'event: ...with its bounce type');
select pg_temp.assert(public.mpt_record_email_event('m_hard', 'delivered') = 0, 'event: a delivered event after a bounce cannot undo it');
select pg_temp.assert(public.mpt_record_email_event('m_soft', 'bounced', now(), 'transient') = 1, 'event: a transient bounce is recorded');
select pg_temp.assert(public.mpt_record_email_event('m_follow', 'delivered') = 1 and public.mpt_record_email_event('m_follow', 'complained') = 1 and public.mpt_record_email_event('m_follow', 'bounced', now(), 'permanent') = 0, 'event: a complaint beats delivered and cannot be overwritten by a bounce');
select pg_temp.assert(public.mpt_record_email_event('m_conf', 'clicked') = 1 and public.mpt_record_email_event('m_conf', 'clicked') = 1, 'event: two clicks are recorded');
select pg_temp.assert((select click_count from public.email_sends where provider_message_id = 'm_conf') = 2 and (select status from public.email_sends where provider_message_id = 'm_conf') is null, 'event: clicks are counted and never change the status');
select pg_temp.assert(public.mpt_record_email_event('nobody', 'delivered') = 0, 'event: an unknown message id changes nothing');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_record_email_event('m_conf', 'opened')$$) = '22023', 'event: an unknown status (opened: we use no pixels) is refused');
select pg_temp.assert(pg_temp.try_as('service_role', $$select public.mpt_record_email_event('m_conf', 'bounced', now(), 'weird')$$) = '22023', 'event: an unknown bounce type is refused');
select pg_temp.assert((select sent from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'followup') = 3
  and (select delivered from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'followup') = 1
  and (select bounced from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'followup') = 2
  and (select bounced_hard from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'followup') = 1
  and (select complained from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'followup') = 1, 'counts: followup 3 sent, 1 delivered (the complaint), 2 bounced (1 hard), 1 complained');
select pg_temp.assert((select clicked from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'confirm') = 1, 'counts: a clicked email is counted once, however many clicks');
select pg_temp.assert((select sent from public.mpt_email_delivery_counts(now() - interval '1 hour', now() + interval '1 hour') where email_type = 'report') = 1, 'counts: test sends never count');
select pg_temp.assert(not exists (select 1 from public.mpt_email_delivery_counts(now() + interval '1 day', now() + interval '2 days')), 'counts: a window with no sends returns no rows');

-- ===== MPC-9813: confirm gate columns + web_scan_listing_checks (service_role only, cascades with the saved scan) =====
select pg_temp.assert(pg_temp.try_as('anon', $$select 1 from public.web_scan_listing_checks$$) = '42501', 'web_scan_listing_checks: anon must not read');
select pg_temp.assert(pg_temp.try_as('authenticated', $$select 1 from public.web_scan_listing_checks$$) = '42501', 'web_scan_listing_checks: authenticated must not read');
select pg_temp.assert((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'scans' and column_name = 'email_confirm_required') = 'false', 'scans.email_confirm_required defaults to false (existing scans unaffected)');
select pg_temp.assert(exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'web_scan_listing_checks' and c.contype = 'f' and c.confdeltype = 'c'), 'web_scan_listing_checks: deleting the saved scan cascades to it');

reset role;
rollback;
select 'schema.test.sql: all assertions passed' as result;
