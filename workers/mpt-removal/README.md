# mpt-removal (MPC-11668, F4)

Recipe engine for automated broker removal. **Not deployed, F4 stays `planned`.** MPC-11666 declares the `EVIDENCE` (R2 `mpt-removal-evidence`) and `REMOVAL_QUEUE` (`removal-jobs`) bindings and the smoke-test handlers; they bind to nothing until the resources exist and Chris deploys.

- `lib/recipe.js`: the recipe contract (`validateRecipe`, `runVerify`, `evaluateRemoval`).
- `lib/state.js`: the case state machine (`assertTransition`).
- `lib/autoDisable.js`: three consecutive blocked/unknown outcomes disable one recipe version and return one alert flag.
- `lib/run.js`: `runSubmit`, which never calls `submit` for a recipe with `needsHuman` set.
- `lib/recheck.js`, `lib/schedule.js`, `lib/evidence.js`, `lib/receipt.js` (MPC-11671): the re-check run (T+14, T+30, then monthly; one event per case per check; a case is `removed` only through `assertTransition` with both signals), evidence rows (sha256, http_status, `r2_key` null plus a reason code while R2 is absent), and the receipt, signed with `shared/signed-report/signing.ts` and rendered by a read-only handler that is **not mounted**. Database, R2 and the browser layer are injected ports; the daily cron is described below, and the engine has no queue consumer or route yet.
- `lib/subject.js` (MPC-11667d, owner choice 2026-12-01): the minimum a re-check keeps ON THE CASE after its scan is gone: city, a SHA-256 hash of the email (never the email) and the listing URL. **No name is stored.** Migration `20261201120000` drops `subject_name`, makes the signal foreign key `ON DELETE SET NULL` (the case survives the purge), and holds a scan only before `submitted`, with a signed authorisation, for at most 30 days past its deletion time. Nothing writes the columns yet (privacy owner, MPC-11663). Known gap: without a name `personFromCase` is null, so a released case's re-check returns `unknown` and can never be confirmed `removed`.
- `lib/discovery.js` (MPC-11670): find a listing with a search API (`site:<domain> "<name>" "<city>"`), fetch each candidate and verify identity on the page (every name token of 3+ chars and the city); unverified candidates are discarded, a 403/429/CAPTCHA is `not_checked`. Search API and page fetch are injected ports; **no search vendor is wired or chosen yet** (see the PR). Method (`search_api` | `pasted` | `licensed`) goes on `removal_tasks.discovery_method`.
- `recipes/`: spokeo, whitepages, beenverified.
- `test/`: `node --test`; fixtures in `test/fixtures/` (see its README: synthetic, not recordings).

Rules: no CAPTCHA solving, no login automation, no ID upload, no proxy rotation. A wall means `needsHuman` with a reason code and stop.

## The daily re-check (MPC-11671)
`index.js` has a `scheduled` handler (cron `17 3 * * *` in `wrangler.toml`). It calls `lib/scheduled.js`, which starts a run only when ALL of these hold, and otherwise does nothing and returns why:
1. `REMOVAL_ENABLED` is the exact string `"true"` (`"false"` in this repo, so production is off).
2. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set (secrets, set at deploy, never in the repo).
3. A page fetcher was passed. **None exists yet** (the browser layer is MPC-11665 / MPC-11666), so today every run returns `{ ran: false, reason: "no_page_fetcher" }` and touches nothing. This is deliberate: without a fetcher every check would be recorded as `unknown`, and three in a row send a real case to `human_required`.

`lib/db.js` holds the ports over PostgREST, through the recipient wrapper (key `supabase`): `listDue` (open cases in a checkable state whose time has come), `recordEvent` and `storeEvidence` (a repeated insert hits the tables' unique keys, PostgREST answers 409, and that counts as already stored, so a repeated or resumed run writes once), `updateCase`, and recipe health derived from the event log. Not built: the receipt route (it needs a per-receipt token and somewhere to keep it), and the SerpAPI search wiring (free tier only, privacy-owner approval first; see `lib/searchSerpapi.js`).

## MPC-11666: infrastructure smoke test

- `lib/smoke.js`: `queue()` and `email()` handlers that only prove the plumbing. Gated by `SMOKE_ENABLED` (exact `"true"`; wrangler.toml sets `"false"`, so the mailbox rejects everything and the queue retries everything). An email is never stored: only the test nonce, size and sha256.
- `scripts/removal-smoke/run.mjs`: the one run. Without `--run` it only prints the plan and lists missing environment variables. With `--run` it renders one page through Browser Run (records `X-Browser-Ms-Used`), writes and reads one R2 object, pushes and consumes one queue message, and round-trips one email through the alias, then writes `removal-smoke-result.json` (do not commit it).
- Chris's steps, in order: create the R2 bucket, queue and Email Routing rule (route to Worker `mpt-removal`); deploy `mpt-removal` with `SMOKE_ENABLED = "true"`; export `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `SMOKE_ALIAS_ADDRESS`, `SMOKE_EMAIL_FROM`, `RESEND_API_KEY` in his shell; run `node scripts/removal-smoke/run.mjs --run`; set `SMOKE_ENABLED` back to `"false"` and redeploy.

## The receipt page (MPC-11671)
`GET /receipt/<case_id>.<token>` (`lib/receiptRoute.js`, mounted by `index.js`) renders the signed receipt, rebuilt from `removal_events` + `removal_evidence` only and signed with the existing scheme (`shared/signed-report`). It shows a listing URL, so it is closed unless the caller holds the token:
- `token = base64url(HMAC-SHA256(RECEIPT_TOKEN_SECRET, "receipt:v1:" + case_id))`, recomputed and compared in constant time. No table. One link cannot be revoked alone; rotating the secret revokes every link. Mint one with `receiptToken(secret, caseId)`; no route mints tokens.
- Open only if `REMOVAL_ENABLED` is exactly `"true"` and `RECEIPT_TOKEN_SECRET`, `REPORT_SIGNING_KEY`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set. Every refusal (wrong token, unknown case, switched off, tables that do not line up) is the same 404, and a bad token never reaches the database. Non-GET is 405; a database failure is a generic 503.
- Secrets are set at deploy by the owner, never in this repo. `REPORT_SIGNING_PUBLIC_KEYS` (comma separated) lets the page say whether the signing key is one we published.
