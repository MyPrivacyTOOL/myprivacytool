# Removal spine: merge plan (MPC-11667c, written 2026-11-29)

Status of the premise: **PRs 968, 969 and 970 are already merged** (969 at 05:41Z as `76e6cb1`, 968 at 05:47Z as `ab8ee05`, 970 at 06:05Z as `2584001`), followed by 973 (grants) and 974 (event and evidence keys). So there is no "which of the three lands first" left to decide. What is left is the reconcile on top of them, in this branch, in two commits. Nothing here is merged, nothing was applied to any database, and staging was not touched.

## What was wrong, and where it is fixed

| # | Contradiction | State on main before | Fix in this branch |
|---|---|---|---|
| 1 | `unknown` had no home in the SQL | `removal_events.outcome` was free text (<= 40 chars). `removal_tasks.state` has no `unknown` (970 says so on purpose: an unknown check leaves the case in `recheck_due`). | `unknown` is added as a **check outcome**: `removal_events_outcome_vocabulary_check` = `listed \| removed \| unknown`, and a re-check event must carry one. The case state CHECK stays the eleven (see "Decision for you" below). |
| 2 | Event key `case_id:check:N` had no column | Already fixed by #974 (`removal_events.check_index`, unique with `case_id`). | Nothing to add. A test now pins that the key still maps to it. |
| 3 | Receipt not reproducible from events + evidence | Events had no evidence reference, no `recipe_id`; the listing URL lived only on `removal_tasks`. | `removal_events.evidence_ids`, `removal_events.recipe_id`, `removal_evidence.source_url`; evidence ids are deterministic. `buildReceiptFromRows()` builds the receipt from those two tables only and a test proves it equals the live one. |
| 4 | Uncapped hold on `blocked` / `human_required` | `mpt_scan_is_kept` held a scan for any open case, forever, keyed on a state name. | Superseded by owner decision 7 (below): closure is `removal_tasks.is_open` with a reason, not a state. The 30-day cap in the first version of this work is gone. |
| 5 | Draft status | See "Item 5". | Report only, no Notion change. |

## Case lifecycle and retention (item 4, reworked for owner decision 7)

The first version of this work capped the hold on `blocked` / `human_required` at 30 days past the scan's `delete_after`. Decision 7 ("state is not closure", approved by Chris 2026-11-29) replaced the question: `removed` and `still_listed` are workflow states, a re-check re-opens a case, and "are we still responsible for it" is its own field. So, in the (never applied) migration:

- `removal_tasks` gains `is_open` (default true), `closed_at`, `closed_reason`. `is_open = false` needs a time and one of four reasons (`cancelled`, `blocked`, `subscription_ended`, `superseded`); an open case has neither. The database refuses anything else. No scheduler code sets any of them (a test greps the library for it).
- `mpt_scan_is_kept` keys on `r.is_open`, not on a state name. The cap is removed, as you asked in "go".
- Worker, per decision 7 section 2.2: `removed` cases are re-checked at T+30 then monthly; an inconclusive check keeps the case in `recheck_due` and the third in a row goes to `human_required`; `still_listed` is retried three times and the fourth failure goes to `human_required`; `blocked` / `human_required` move only on a human action, never the scheduler. `attempts` counts resubmits; the inconclusive streak is derived from the event log, so the two cannot be mixed up (the decision says `attempts++` for both; this keeps them apart).
- Receipt: prints `Removed on 14 Nov 2026 · last verified clean 26 Nov 2026 · next check 26 Dec 2026`, never "removed" as a bare standing status, and flips to `re_listed` ("Re-listed, re-filing") when a later check finds the listing again.

**Not implemented, needs your decision.** Decision 7 section 2.4 says a scan must not be kept indefinitely merely because a case stays open, store the minimum re-check identifiers on the case (name, city, listing URL, email hash) and let the scan purge once the case reaches `submitted`. That pulls against its own section 2.1 and acceptance criterion 2 (a `removed` case with `is_open = true` still blocks the purge), and it needs new columns holding a person's name, city and email hash. I built 2.1 and the acceptance criteria. The consequence, stated plainly: **an open case now holds the scan with no end**, and a monthly re-check never ends, so the scan lives until the case is closed for one of the four reasons. Decide which sentence wins before this is applied.

Also true and unchanged: the 24h / 4h countdown notices skip a kept scan (same function), so a scan held by an open case gets no countdown; purging a scan cascades to its case, evidence rows and authorisation, and the R2 objects must be deleted by the job that deletes a case (MPC-11666). Billing note: `removal_events.billable` is true for every two-signal `removed` event, and a removed case is now re-checked monthly, so billing must count the first one per case, not every one.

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
1. **Migration order and what production already has (checked read-only 2026-11-29 11:55 UTC).** Production's migration history already holds `20261129040000_mpc_11667_removal_engine_schema`, `20261129060000_mpc_11671_removal_evidence_event_keys` and `20261129061000_mpc_11667b_removal_events_grants`. PR 981 had renamed the 11671 file to `20261129090000`, so a `deploy-supabase.yml` dry run failed with `Remote migration versions not found in local migrations directory` (two runs, apply step skipped, nothing changed). The file is back at `20261129060000`, so local and remote match and the dry run should list **exactly one** migration: `20261129100000_mpc_11667c_removal_spine_reconcile.sql`. If it lists anything else, or fails, stop. Do not run `supabase migration repair`. The four removal tables held 0 rows on production (counts only), so the new CHECKs have nothing to reject.
2. Counts only on live: `select count(*) from public.removal_events;` and `select count(*) from public.removal_evidence;`. This migration adds CHECKs that validate existing rows; both are expected to be 0 (the engine has never run).

### Step 1: merge the schema commit (`2429ad4`)
- Breaks: nothing at merge. Migrations are manual dispatch and nothing deploys `supabase/migrations` on merge. The CI gate runs `npm run test:db`, which now includes `mpc-11667c-removal-spine.test.sql`.
- Proof that the spine holds after this step (database half): `npm run test:db` exit 0. Locally it passed, and I checked it bites: with the purge guard put back on state names, or the two-signal CHECK removed, the new test fails.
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
select prosrc like '%r.is_open%' and prosrc not like '%removed%' as guard_ok from pg_proc where oid = 'public.mpt_scan_is_kept(public.scans)'::regprocedure;
select count(*) = 3 as lifecycle_columns_ok from information_schema.columns where table_schema='public' and table_name='removal_tasks' and column_name in ('is_open','closed_at','closed_reason');
select pg_get_constraintdef(oid) !~ 'unknown' as state_check_still_eleven from pg_constraint where conname = 'removal_tasks_state_check';
```
  Expect six `true`s. The migration is idempotent, so re-running it is safe if something is interrupted.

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
1. Decision 7 section 2.4 versus 2.1 (indefinite hold on an open case; identifiers on the case), and the missing countdown notice (above).
2. "A re-check fetches the one supplied page URL and nothing else" and "two independent signals" meet at `search_result`: the second signal is a search, and its source (`page.search`) is an injected port that nothing implements. If it is a paid search API (MPC-11670), say so; if it were a scrape it would break your rule. Until it exists, `removed` cannot happen live.
3. The empty-search change makes `removed` harder: a broker whose search returns literally no results when the person is gone will now read `unknown`, not `gone`. That is the safe direction under your rule, but it needs a recorded real search before anyone relies on it. The three recipes stay at `version: 1`; they have never run live.
4. `still_listed` is "closed" for the scan purge although the re-check run keeps checking it (flagged in #974, still not decided).
5. The evidence table can be updated by `service_role`, the event log cannot. The event names evidence by id, not by hash, so the log does not by itself prove a hash was not edited; the receipt signature does once issued. Say if you want the hash copied into the event too.
