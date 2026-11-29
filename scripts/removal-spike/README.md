# Removal spike (MPC-11665, feature F4, parent MPC-9821)

Throwaway proof of concept. Not a product route, not wired into CI beyond the dry-run test.

Three assumptions, two working days:

- **A.** A headless browser can complete a real Spokeo opt-out submission unaided.
- **B.** From a fetched listing page we can tell whether the person is `listed` or `removed`.
- **C.** We can measure the cost of both.

## Status: harness built, live run NOT done

The harness and its dry-run test exist and pass. **A, B and C are still unproven.** Two things are missing:

1. **A listing to point at.** A listing exists because a broker scraped public records, so the company test identity (`hello@myprivacytool.io`) has none and the opt-out form would be asked to remove something that does not exist. The legitimate sources, in order: Chris's own Spokeo profile (he is the data subject and consents); a colleague who consents; or classifier-only proof against a page we control (the dry run below already does this locally, and proves nothing about a broker).
2. **A run from a machine with ordinary internet.** The cloud agent environment this was built in cannot reach `www.spokeo.com`. That is the **agent's egress proxy refusing the tunnel (HTTP 403, "no rule or network setting allows this host")**, not Spokeo defending itself. It says nothing about whether the form can be automated. The spike is local Playwright and needs no Cloudflare account, so run it from a normal machine.

## Run it

Dry run, local fake broker, no internet (this is what the test does). Prints the same four lines as a live run:

```bash
node scripts/removal-spike/run.mjs --dry-run --scenario removed   # or still-listed | captcha | login-wall
node scripts/removal-spike/run.mjs --dry-run --detect-only        # one fetch, no form
```

Live, **B only**: one fetch of one page, the form is never opened. Needs Playwright (`npm ci`, then `npx playwright install chromium` if Chromium is missing).

```bash
SPIKE_LISTING_URL="<the consenting listing>" \
SPIKE_NAME="<name on the listing>" SPIKE_CITY="<city>" \
SPIKE_CONSENT="<who the data subject is, that they agree, date>" \
  node scripts/removal-spike/spokeo.mjs --detect-only
```

Live, **A + B + C**: one submission with the company email, then one re-fetch:

```bash
SPIKE_ALLOW_SUBMIT=yes \
SPIKE_LISTING_URL="<the consenting listing>" \
SPIKE_NAME="<name on the listing>" SPIKE_CITY="<city>" \
SPIKE_EMAIL="hello@myprivacytool.io" \
SPIKE_CONSENT="<who the data subject is, that they agree, date>" \
  node scripts/removal-spike/spokeo.mjs
```

`SPIKE_NAME` (and optionally `SPIKE_CITY`) are used **locally** to recognise the page. They are never typed into the form. What goes to Spokeo is the listing URL and the company email, nothing else.

Stdout is exactly four lines, with no personal data in them, ready to paste back:

```text
outcome: <listed|removed|blocked|unknown> (<reasons>)
signals (last listing fetch): http=<...> content=<...> agreed=<yes|no> (two readings of one fetch, not independent)
durationMs: <n>
wall: <captcha|login_wall|id_upload|http_4xx|...> at <step>   or   none
```

Artefacts go to `scripts/removal-spike/out/<timestamp>/` (git-ignored, because they contain the listing; the path is printed on stderr): `result.json`, plus an `.html` and `.png` per step, each with a sha256 and timestamp in `result.json`. `SPIKE_OUT` overrides the folder. Do not commit them.

The test:

```bash
node --test scripts/removal-spike/removal-spike.test.mjs
```

It runs in `npm run test:workers:node`. The classifier, guard and delay tests always run. The browser scenarios skip themselves where Chromium is not installed (the CI unit job does not install it). `MPT_SPIKE_CHROMIUM` points at a specific Chromium binary.

## What a run does

1. Fetch the listing, screenshot it, classify it. Not `listed` => stop, nothing submitted. With `--detect-only` it stops here.
2. Load the opt-out form. CAPTCHA, login wall, ID upload or an HTTP 401/403/429/503 => stop, outcome `blocked`, `wall` says where. Nothing is solved, outsourced or bypassed.
3. Fill the listing URL and the company email, click once. If the result page then shows a CAPTCHA / login / ID step, outcome is `blocked`.
4. Wait at least 2 s, re-fetch the same listing once, classify it.

Verdicts: `listed`, `removed`, `blocked`, plus `unknown` when the page matches none of them. `unknown` is an honest fourth answer; the brief asks for the first three.

## Guards (enforced in code, covered by the test)

- The email must end in `@myprivacytool.io` (default `hello@myprivacytool.io`).
- A live run needs `SPIKE_CONSENT`, a line saying who the data subject is and that they agree. **The harness cannot verify it**; it is recorded in `result.json` and is the operator's statement. An earlier version required "MPT TEST" in the name instead; that fitted a synthetic identity and cannot fit a real consenting person's profile, so the consent line replaced it. The dry-run fixture still requires "MPT TEST".
- A submission needs `SPIKE_ALLOW_SUBMIT=yes` (exactly that word); otherwise pass `--detect-only`.
- The URL must be `https` and on `spokeo.com`.
- At least 2000 ms between requests, one attempt, one submission, no parallelism.
- Default browser fingerprint, no proxies, no credential sharing, no scraping of Spokeo search.

## Known limits of the spike

- **The form selectors are generic guesses** (`input[type=url]`, `input[type=email]`, a button named opt out / submit / remove). They have never met the real Spokeo form. If they miss, the run ends `unknown`, `wall: form_fields_not_found`, having submitted nothing.
- **The two "signals" are two readings of one response** (HTTP status and page content). They are not independent, so `agreed=yes` is weaker than the build spec's two-signal rule, which needs a separate second check (search absence, or a second fetch). The spike has one fetch and may not scrape Spokeo's search, so it cannot do better. `removed` is a single-fetch verdict, not a confirmed removal.
- **A real run can only show `listed` straight after submitting.** Spokeo needs the emailed confirmation link clicked and the spike does not read mail. So B's `removed` side is only reachable after a person opens the message in the company inbox and clicks the link, then someone re-runs `--detect-only` once Spokeo has processed it (the guide below says 24 to 48 hours). The `removed` outcome in the dry run comes from a fake broker that removes instantly; that is a fixture, not a finding.
- **Whether a confirmation email is required** is recorded as `awaitingEmailConfirmation` from the result page text only. The repo's Spokeo guide (`src/data/optOutGuides.json`, last verified 2026-10-05) says the form has an "I'm not a robot" check, then an email whose link must be clicked within 72 hours. That is documentation, not a measurement here; if it still holds, A ends `blocked` at the CAPTCHA, which is a valid result.
- **`X-Browser-Ms-Used`** is read from page responses if one carries it; otherwise `browserMsUsed` is `null`. Cloudflare returns that header on its Browser Run API responses, which this script does not call. Browser Run is untested here. `MPT_SPIKE_CDP_URL` makes the script attach to a remote browser over CDP, also untested. Until it is measured, `estimatedBrowserCostUsd` is wall-clock time at $0.09 per browser-hour, an estimate and not a bill. A local Chromium run's `durationMs` is only an order of magnitude for Browser Run time.

## What a production version would need that this does not have

- Discovery of the listing (the spike is handed a URL), via a paid search API plus page confirmation, not broker-search scraping.
- Reading the confirmation email: per-case alias, Email Worker, link parsing, clicking it inside the rate limit.
- A genuinely independent second verification signal and the T+14 / T+30 / monthly re-checks, run on a scheduler.
- Per-case signed authorisation before any submit; evidence in encrypted storage with a retention rule and Privacy wording that matches.
- A versioned recipe per broker, auto-disable after three `blocked`/`unknown` outcomes, per-broker rate limits enforced by a queue, and a human queue for CAPTCHA / ID steps.
- Real selectors, recorded fixtures of the real form, and a way to notice when the form changes.
- **Network reach to the brokers.** The agent environment's egress allowlist does not include `spokeo.com` or the other four pilot brokers. Either allowlist them or run the pilot (MPC-11675) from somewhere that can reach them; decide before case 1 of 20.

## Live result (fill in)

| | |
|---|---|
| Date / who ran it, and from where | |
| Whose listing, and the consent line (not the URL) | |
| `outcome` and reasons | |
| `signals` and whether they agreed | |
| `durationMs` / `browserMsUsed` / estimated cost | |
| `wall` (kind and step) | |
| A: submitted unaided? | |
| B: verdict from the re-fetch; for `removed`, how long after the confirmation click | |
| Confirmation email required, and what it asked for | |
| B proven only against a fixture we control? (say so if yes) | |
