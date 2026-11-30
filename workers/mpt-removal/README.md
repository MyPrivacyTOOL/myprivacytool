# mpt-removal (MPC-11668, F4)

Recipe engine for automated broker removal. **Not deployed, no bindings live, F4 stays `planned`.**

- `lib/recipe.js`: the recipe contract (`validateRecipe`, `runVerify`, `evaluateRemoval`).
- `lib/state.js`: the case state machine (`assertTransition`).
- `lib/autoDisable.js`: three consecutive blocked/unknown outcomes disable one recipe version and return one alert flag.
- `lib/run.js`: `runSubmit`, which never calls `submit` for a recipe with `needsHuman` set.
- `lib/recheck.js`, `lib/schedule.js`, `lib/evidence.js`, `lib/receipt.js` (MPC-11671): the re-check run (T+14, T+30, then monthly; one event per case per check; a case is `removed` only through `assertTransition` with both signals), evidence rows (sha256, http_status, `r2_key` null plus a reason code while R2 is absent), and the receipt, signed with `shared/signed-report/signing.ts` and rendered by a read-only handler that is **not mounted**. Database, R2 and the browser layer are injected ports; there is no cron, queue or route yet.
- `lib/discovery.js` (MPC-11670): find a listing with a search API (`site:<domain> "<name>" "<city>"`), fetch each candidate and verify identity on the page (every name token of 3+ chars and the city); unverified candidates are discarded, a 403/429/CAPTCHA is `not_checked`. Search API and page fetch are injected ports; **no search vendor is wired or chosen yet** (see the PR). Method (`search_api` | `pasted` | `licensed`) goes on `removal_tasks.discovery_method`.
- `recipes/`: spokeo, whitepages, beenverified.
- `test/`: `node --test`; fixtures in `test/fixtures/` (see its README: synthetic, not recordings).

Rules: no CAPTCHA solving, no login automation, no ID upload, no proxy rotation. A wall means `needsHuman` with a reason code and stop.

## The daily re-check (MPC-11671)
`index.js` has a `scheduled` handler (cron `17 3 * * *` in `wrangler.toml`). It calls `lib/scheduled.js`, which starts a run only when ALL of these hold, and otherwise does nothing and returns why:
1. `REMOVAL_ENABLED` is the exact string `"true"` (`"false"` in this repo, so production is off).
2. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set (secrets, set at deploy, never in the repo).
3. A page fetcher was passed. **None exists yet** (the browser layer is MPC-11665 / MPC-11666), so today every run returns `{ ran: false, reason: "no_page_fetcher" }` and touches nothing. This is deliberate: without a fetcher every check would be recorded as `unknown`, and three in a row send a real case to `human_required`.

`lib/db.js` holds the ports over PostgREST, through the recipient wrapper (key `supabase`): `listDue` (open cases in a checkable state whose time has come), `recordEvent` and `storeEvidence` (insert-or-ignore on the tables' unique keys, so a repeated or resumed run writes once), `updateCase`, and recipe health derived from the event log. Not built: the receipt route (it needs a per-receipt token and somewhere to keep it), and the SerpAPI search wiring (free tier only, privacy-owner approval first; see `lib/searchSerpapi.js`).
