# Probe record: the built email checks (MPC-11569), 2026-12-01

**Why.** The task's rule: no check goes Live unless it was observed returning real data at least once. In production (2026-11-07 to 2026-11-27) only `email-provider` had ever returned `found`; the other five had only returned `clear`. This record is the observation for those five.

**How.** `node scripts/probe-email-checks.mjs` runs the REAL check functions from `workers/scan-report/lib/emailHexagons.js` with real network calls (Gravatar, Libravatar, GitHub, RDAP) from a Claude Code cloud session, through the session's HTTPS proxy (`NODE_USE_ENV_PROXY=1`). It prints only the status and a failure reason. It never prints the value text, and it does not print an address unless `--show-address` is passed. The owner's address is **not** recorded here (label `owner-address`); only a SHA-256 hash of it went to Gravatar and Libravatar, and the owner chose their own address in session.

| Check | Input (label) | Result | Control (nothing should be found) |
| --- | --- | --- | --- |
| `email-name` | synthetic name-like address `john.smith1990@example.com` (pure logic, no network) | **found** | `xk92qz@example.com`: clear |
| `email-profile` (Gravatar) | owner-address (hash only sent) | **found** | random `.invalid` address: clear |
| `email-libravatar` | owner-address (hash only sent) | **found** | random `.invalid` address: clear |
| `email-github-commits` | `noreply@anthropic.com`, the bot address this repository's own commits use (the plain address goes to GitHub) | **found** | random `.invalid` address: clear |
| `email-domain-record` | `example.com`; `myprivacytool.io`; `wikipedia.org` | **no found** (see below) | n/a |

Result: **4 of the 5 returned a real `found` with a clear control.** Those four move to Live. `email-provider` was already Live.

## `email-domain-record` stays In build
It has not returned `found` anywhere, and the probe shows why it rarely can:
* `example.com` (`.com`): the answer came from the registry, which holds only the registrar, not the owner's details, so the check says `clear`.
* `myprivacytool.io` (`.io`): rdap.org has no record for it, so `not_checked` ("no public registration record was available").
* `wikipedia.org` (`.org`): the registry's own RDAP host is not on this environment's network allowlist, so the lookup could not complete (`not_checked`).
A `found` needs a registry that still publishes the owner's contact details, which is rare after GDPR redaction. Per the rule it stays In build until one real `found` is recorded here; then add its id to `EMAIL_LIVE_IDS` in `shared/hexagon-registry/tileState.js` and `public/footprint/index.html` and run `node scripts/build-hexagon-catalogue.mjs`. Consider whether the check is worth keeping.

## Limits, said plainly
* `email-name` is logic on the address text, so its `found` shows the logic works, not that a network source answered.
* `email-github-commits` was observed on a bot address, not a private person's. GitHub only indexes default-branch commits, so `clear` is never proof an address appears nowhere (the check's own wording already says so).
* This does not show how often real users will see `found`; it shows each check can.
