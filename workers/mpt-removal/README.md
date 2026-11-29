# mpt-removal (MPC-11668, F4)

Recipe engine for automated broker removal. **Not deployed, no bindings live, F4 stays `planned`.**

- `lib/recipe.js`: the recipe contract (`validateRecipe`, `runVerify`, `evaluateRemoval`).
- `lib/state.js`: the case state machine (`assertTransition`).
- `lib/autoDisable.js`: three consecutive blocked/unknown outcomes disable one recipe version and return one alert flag.
- `lib/run.js`: `runSubmit`, which never calls `submit` for a recipe with `needsHuman` set.
- `lib/recheck.js`, `lib/schedule.js`, `lib/evidence.js`, `lib/receipt.js` (MPC-11671): the re-check run (T+14, T+30, then monthly; one event per case per check; a case is `removed` only through `assertTransition` with both signals), evidence rows (sha256, http_status, `r2_key` null plus a reason code while R2 is absent), and the receipt, signed with `shared/signed-report/signing.ts` and rendered by a read-only handler that is **not mounted**. Database, R2 and the browser layer are injected ports; there is no cron, queue or route yet.
- `lib/lifecycle.js`, `lib/closure.js` (MPC-11671, decision 7 / MPC-11667c): `removed` and `still_listed` are workflow states, not closure. A removed case is re-checked at T+30 and then monthly; `still_listed` is re-filed (`submitting`) at most 3 times and then goes to `human_required`; an inconclusive check stays `recheck_due` with `attempts` + 1 and the third hands the case to a person; `blocked` and `human_required` return to `submitting` only on an explicit human action (`ctx.actor === 'human'`), never from the scheduler. Whether a case is still ours is `removal_tasks.is_open`, not its state: it keeps its scan out of the purge, and goes false only through `closePatch()` with one of four reasons (cancelled, blocked, subscription_ended, superseded). The re-check run never writes it.
- `recipes/`: spokeo, whitepages, beenverified.
- `test/`: `node --test`; fixtures in `test/fixtures/` (see its README: synthetic, not recordings).

Rules: no CAPTCHA solving, no login automation, no ID upload, no proxy rotation. A wall means `needsHuman` with a reason code and stop.
