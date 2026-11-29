# Removal spine: merge plan (MPC-11667c, written 2026-11-29)

Status of the premise: **PRs 968, 969 and 970 are already merged** (969 at 05:41Z as `76e6cb1`, 968 at 05:47Z as `ab8ee05`, 970 at 06:05Z as `2584001`), followed by 973 (grants) and 974 (event and evidence keys). So there is no "which of the three lands first" left to decide. What is left is the reconcile on top of them, in this branch, in two commits. Nothing here is merged, nothing was applied to any database, and staging was not touched.

## What was wrong, and where it is fixed

| # | Contradiction | State on main before | Fix in this branch |
|---|---|---|---|
| 1 | `unknown` had no home in the SQL | `removal_events.outcome` was free text (<= 40 chars). `removal_tasks.state` has no `unknown` (970 says so on purpose: an unknown check leaves the case in `recheck_due`). | `unknown` is added as a **check outcome**: `removal_events_outcome_vocabulary_check` = `listed \| removed \| unknown`, and a re-check event must carry one. The case state CHECK stays the eleven (see "Decision for you" below). |
| 2 | Event key `case_id:check:N` had no column | Already fixed by #974 (`removal_events.check_index`, unique with `case_id`). | Nothing to add. A test now pins that the key still maps to it. |
| 3 | Receipt not reproducible from events + evidence | Events had no evidence reference, no `recipe_id`; the listing URL lived only on `removal_tasks`. | `removal_events.evidence_ids`, `removal_events.recipe_id`, `removal_evidence.source_url`; evidence ids are deterministic. `buildReceiptFromRows()` builds the receipt from those two tables only and a test proves it equals the live one. |
| 4 | Uncapped hold on `blocked` / `human_required` | `mpt_scan_is_kept` held a scan for any open case, forever. | Capped, see below. |
| 5 | Draft status | See "Item 5". | Report only, no Notion change. |

## The retention cap (item 4): 30 days past the scan's own `delete_after`

`blocked` and `human_required` are the two open states the engine cannot move on its own (the broker needs a CAPTCHA, login or ID check that we never bypass, or a person must act). A case nobody picks up would otherwise hold a person's email address and scan for ever. Cap = `scans.delete_after + 30 days`, for those two states only. Why 30: four weeks for a person to act after the scan's own 7-day deadline, which covers the T+30 re-check window a submitted request is judged on, and it is short enough that "we keep it until someone closes the case" is never true. The other open states are engine-driven and keep the hold. Change `interval '30 days'` in the migration if you want another number.

Consequences you should know about before approving:
- After the cap the scan is purged and its case, evidence rows and authorisation go with it by cascade. The anonymous `removal_events` log stays. R2 objects are not deleted by the database (open point from 968, MPC-11666).
- The 24h / 4h countdown notices skip a kept scan (same function), so a scan held by a blocked / human_required case gets **no** countdown before the capped purge. That was already true for the uncapped hold; the cap makes it a purge without a notice.
- 968's description says the MPC-8659 rule "had a 30-day cap past expiry". The archived MPC-8659 migration does not: it says never purge a scan with an open task, no end. The 30 days is therefore a new number, not a restored one.

## Rules, and where each is enforced

| Rule | SQL | Worker |
|---|---|---|
| Failed, empty, blocked or timed-out check is `unknown` | outcome vocabulary + a re-check event must carry an outcome | fetch failure or timeout is recorded as an unknown check with a `capture_failed` evidence row (it used to be dropped); an empty search result list is `unknown` (it used to be `gone`); walls, 403/429/5xx, empty body, failed search were already `unknown` |
| `removed` needs two independent signals | `removal_events_removed_needs_two_signals_check`: a `removed` event needs outcome `removed` and `reason_code = 'page_content+search_result'` | `assertTransition` (already), `isBillableCheck` |
| Only a two-signal `removed` is billable | stored column `removal_events.billable` | `isBillableCheck` (same predicate). Billing must read `billable`, never `removal_tasks.state`, which is a cache. |
| Flag | none | `REMOVAL_ENABLED` plain binding, `"false"` in `wrangler.toml`, only the exact string `"true"` is on. Nothing reads it yet (no handler, cron, queue or route exists). Staging sets `"true"` in its own deploy config, which is not in this repo and which I did not touch. |

Not touched, as instructed: `featureStatus.ts` (F4 stays `planned`), `capability_min_tier` and plan allowances, `workers/scan-report/**`. No new fetching: a re-check still fetches the one supplied URL; the second signal (`search_result`) is supplied by a port that does not exist yet (see open question 2).

## Decision for you: item 1 as written versus the settled vocabulary

The brief says "#968's state CHECK has no `unknown`. Add `unknown` to the CHECK" and also that the eleven case states are settled. Both cannot be applied to `removal_tasks_state_check`: a twelfth state would contradict the settled list, the worker's `STATES` (a test now diffs it against the migration) and #970's design, in which an unknown check leaves the case in `recheck_due`. I read it as: `unknown` belongs in the **outcome** CHECK, which is what this branch does. If you really want a twelfth case state, that is a separate decision and a different migration; the test `the case states in the SQL CHECK are the eleven in STATES` will fail until both sides move together.

## Order

There is one branch with two commits, in merge order: the schema commit, then the Worker commit. I could only push to the branch I was assigned, so they are commits rather than two branches. Merge as a merge commit (not a squash) if you want the order to survive in history. Merging is yours; auto-merge is not enabled.

### Step 0: before anything is merged or applied (read-only, you)
1. **Migration order (updated after #979 merged).** The duplicate `20261129060000` versions are fixed on `main`: #976 moved the grants file to `20261129061000` and #981 moved the event-keys file to `20261129090000`. That left this migration, first numbered `...070000`, sorting BEFORE the file that adds `removal_events.check_index`, which it uses, so `test:db` failed on `main`. It is renamed `20261129100000` and a test now asserts it sorts after every migration that adds `check_index`. Run `deploy-supabase.yml` with `dry_run=true` and confirm the pending list is exactly the unapplied ones in this order: `...061000`, `...090000`, `...100000` (`...040000` is already applied on production per MPC-11667's Notion row).
2. Counts only on live: `select count(*) from public.removal_events;` and `select count(*) from public.removal_evidence;`. This migration adds CHECKs that validate existing rows; both are expected to be 0 (the engine has never run).

### Step 1: merge the schema commit (`2429ad4`)
- Breaks: nothing at merge. Migrations are manual dispatch and nothing deploys `supabase/migrations` on merge. The CI gate runs `npm run test:db`, which now includes `mpc-11667c-removal-spine.test.sql`.
- Proof that the spine holds after this step (database half): `npm run test:db` exit 0. Locally it passed, and I checked it bites: with the 30-day cap removed, or the two-signal CHECK removed, the new test fails.
- Worker on main at this point still works against the new schema: its events satisfy the new CHECKs (verdict in the vocabulary, a removed event names both signals) and the new columns default.

### Step 2: apply the migration to staging (you; I cannot reach staging) then to production
- Order matters here: apply the migration **before** any Worker that writes `evidence_ids`, `recipe_id` or `source_url`, or those inserts fail. Nothing writes them today.
- Breaks: `ADD COLUMN ... GENERATED ALWAYS ... STORED` rewrites `removal_events` under an exclusive lock; trivial while the table is empty. The append-only triggers do not fire on a rewrite. A non-empty table with a stray outcome would make the migration fail loudly, not silently.
- Proof after applying (read-only, run it on staging and again on live):
```sql
select count(*) = 5 as constraints_ok from pg_constraint where conrelid = 'public.removal_events'::regclass and conname in
  ('removal_events_outcome_vocabulary_check','removal_events_check_needs_outcome_check','removal_events_removed_needs_two_signals_check','removal_events_recipe_id_check','removal_events_evidence_ids_check');
select count(*) = 3 as event_columns_ok from information_schema.columns where table_schema='public' and table_name='removal_events' and column_name in ('recipe_id','evidence_ids','billable');
select count(*) = 1 as source_url_ok from information_schema.columns where table_schema='public' and table_name='removal_evidence' and column_name='source_url';
select prosrc like '%interval ''30 days''%' as cap_ok from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure;
select pg_get_constraintdef(oid) !~ 'unknown' as state_check_still_eleven from pg_constraint where conname = 'removal_tasks_state_check';
```
  Expect five `true`s. The migration is idempotent, so re-running it is safe if something is interrupted.

### Step 3: merge the Worker commit (`3da0559`)
- Breaks: nothing deployed (`mpt-removal` has no deploy workflow, `workers_dev = false`, `index.js` stays inert). Merging it before Step 2 is harmless for the same reason, but the receipt rebuild would not match a database that lacks the columns.
- Proof the spine works: `node --test workers/mpt-removal/test/spine.test.mjs` (30 tests). The ones to look at: `REBUILD (removed)` (receipt from the two tables equals the live one and its signature verifies), `REBUILD: the receipt does not read removal_tasks`, the eleven `unknown, never removed:` cases, and `REMOVAL_ENABLED: only the exact string "true" is on`. Checked by mutation: weaken the empty-search guard, drop `evidence_ids`, put the fetch-failure path back, or lower the billable predicate to one signal, and a named test fails.
- Not provable yet: anything against a real broker. Fixtures are still synthetic, the spike (MPC-11665) has not run live, and the second signal's source does not exist (open question 2).

## Item 5: Notion versus GitHub

- GitHub is right: #969 is `draft: false` and merged (`76e6cb1`, 05:41Z). #968 and #970 are also merged and not drafts.
- I could not find the phrase "draft until CI gate is green" in the Notion row for #969 (MPC-11668). That row says "CI gate green, auto-merged". If the note you mean is somewhere else, send me the link.
- Notion text that is wrong and that I did find: the page "6 · ACTION PLAN" says PRs 968 and 970 are "open, 970 held behind 968" and "Hold 970, merge 968, then rebase". Both are merged. Suggested replacement: "PRs 968, 969 and 970 merged 2026-11-29 (05:47Z, 05:41Z, 06:05Z). Reconcile in MPC-11667c." I changed no Notion row or status.
- #968's own description still says "this PR is a draft and is not merged". It is stale; I did not edit it.

## Open questions for you
1. Retention cap length and the missing countdown notice (above).
2. "A re-check fetches the one supplied page URL and nothing else" and "two independent signals" meet at `search_result`: the second signal is a search, and its source (`page.search`) is an injected port that nothing implements. If it is a paid search API (MPC-11670), say so; if it were a scrape it would break your rule. Until it exists, `removed` cannot happen live.
3. The empty-search change makes `removed` harder: a broker whose search returns literally no results when the person is gone will now read `unknown`, not `gone`. That is the safe direction under your rule, but it needs a recorded real search before anyone relies on it. The three recipes stay at `version: 1`; they have never run live.
4. `still_listed` is "closed" for the scan purge although the re-check run keeps checking it (flagged in #974, still not decided).
5. The evidence table can be updated by `service_role`, the event log cannot. The event names evidence by id, not by hash, so the log does not by itself prove a hash was not edited; the receipt signature does once issued. Say if you want the hash copied into the event too.
