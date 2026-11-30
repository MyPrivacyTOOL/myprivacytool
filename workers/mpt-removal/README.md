# mpt-removal (MPC-11668, F4)

Recipe engine for automated broker removal. **Not deployed, no bindings live, F4 stays `planned`.**

- `lib/recipe.js`: the recipe contract (`validateRecipe`, `runVerify`, `evaluateRemoval`).
- `lib/state.js`: the case state machine (`assertTransition`).
- `lib/autoDisable.js`: three consecutive blocked/unknown outcomes disable one recipe version and return one alert flag.
- `lib/run.js`: `runSubmit`, which never calls `submit` for a recipe with `needsHuman` set.
- `lib/recheck.js`, `lib/schedule.js`, `lib/evidence.js`, `lib/receipt.js` (MPC-11671): the re-check run (T+14, T+30, then monthly; one event per case per check; a case is `removed` only through `assertTransition` with both signals), evidence rows (sha256, http_status, `r2_key` null plus a reason code while R2 is absent), and the receipt, signed with `shared/signed-report/signing.ts` and rendered by a read-only handler that is **not mounted**. Database, R2 and the browser layer are injected ports; there is no cron, queue or route yet.
- `lib/subject.js` (MPC-11671, decision 7 section 2.4): the identifiers a re-check needs (name, city, a SHA-256 hash of the email; the listing URL is already on the case) are stored ON THE CASE, never the email. Migration `20261201100000` adds the columns and a trigger that sets `signal_id` to null once a case is open, submitted and holds all of them, so its scan can purge on its normal schedule while the case, its evidence and its monthly re-check carry on. Closing a case clears the identifiers. Nothing writes them yet: the submit step is not built.
- `lib/discovery.js` (MPC-11670): find a listing with a search API (`site:<domain> "<name>" "<city>"`), fetch each candidate and verify identity on the page (every name token of 3+ chars and the city); unverified candidates are discarded, a 403/429/CAPTCHA is `not_checked`. Search API and page fetch are injected ports; **no search vendor is wired or chosen yet** (see the PR). Method (`search_api` | `pasted` | `licensed`) goes on `removal_tasks.discovery_method`.
- `recipes/`: spokeo, whitepages, beenverified.
- `test/`: `node --test`; fixtures in `test/fixtures/` (see its README: synthetic, not recordings).

Rules: no CAPTCHA solving, no login automation, no ID upload, no proxy rotation. A wall means `needsHuman` with a reason code and stop.
