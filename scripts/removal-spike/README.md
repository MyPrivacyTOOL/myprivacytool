# Removal spike (MPC-11665, feature F4, parent MPC-9821)

Throwaway proof of concept. Not a product route, not wired into CI beyond the dry-run test.

Three assumptions, two working days:

- **A.** A headless browser can complete a real Spokeo opt-out submission unaided.
- **B.** From a fetched listing page we can tell whether the person is `listed` or `removed`.
- **C.** We can measure the cost of both.

## Status: harness built, live run NOT done

The harness and its dry-run test exist and pass. **A, B and C are still unproven** because a live run needs two things this session did not have:

1. A listing URL for a Spokeo profile that genuinely belongs to the company test identity (or a public sample page, for B only). Nobody has supplied one and none is invented here.
2. Network access to `www.spokeo.com`. The cloud sandbox this was built in refuses that host.

Fill in the table at the bottom when a live run happens.

## Run it

Dry run, local fake broker, no internet (this is what the test does):

```bash
node scripts/removal-spike/run.mjs --dry-run --scenario removed   # or still-listed | captcha | login-wall
```

Live run, one attempt. Only after Chris has supplied the URL:

```bash
node scripts/removal-spike/run.mjs \
  --listing-url "https://www.spokeo.com/<profile-of-the-test-identity>" \
  --test-name "MPT TEST <label>" --city "<city on the profile>" \
  --confirm-owned
```

The test:

```bash
node --test scripts/removal-spike/removal-spike.test.mjs
```

It runs in `npm run test:workers:node`. The classifier, guard and delay tests always run. The browser scenarios skip themselves where Chromium is not installed (the CI unit job does not install it). Set `MPT_SPIKE_CHROMIUM` to point at a specific Chromium binary.

Output goes to `scripts/removal-spike/out/<timestamp>/` (git-ignored: evidence is personal data): `result.json`, plus an `.html` and `.png` for each step, each with a sha256 and timestamp in `result.json`.

## What a run does

1. Fetch the listing, screenshot it, classify it. Not `listed` => stop, nothing submitted.
2. Load the opt-out form. CAPTCHA, login wall, ID upload or an HTTP 401/403/429/503 => stop, outcome `blocked`. Nothing is solved, outsourced or bypassed.
3. Fill the profile URL and `hello@myprivacytool.io`, click once. If the result page then shows a CAPTCHA / login / ID step, outcome is `blocked`.
4. Wait at least 2 s, re-fetch the same listing once, classify it.

Verdicts: `listed`, `removed`, `blocked`, plus `unknown` when the page matches none of them. `unknown` is an honest fourth answer; the brief asks for the first three.

## Guards (enforced in `run.mjs`, covered by the test)

- `--test-name` must contain `MPT TEST`. `--email` must end in `@myprivacytool.io` (default `hello@myprivacytool.io`).
- A live run needs `--confirm-owned`, an `https` `spokeo.com` URL, and nothing else. It refuses to run otherwise.
- At least 2000 ms between requests, one attempt, one submission, no parallelism.
- Default browser fingerprint, no proxy rotation, no credential sharing, no scraping of Spokeo search.

## Known limits of the spike

- **The form selectors are generic guesses** (`input[type=url]`, `input[type=email]`, a button named opt out / submit / remove). They have never met the real Spokeo form. If they miss, the run ends `unknown` with `form_fields_not_found`, having submitted nothing.
- **`removed` is a single-signal verdict** (HTTP 404/410, or gone-text with the identifiers absent). The build spec wants two independent signals before production marks anything removed. The spike has one fetch.
- **Right after a real submission the listing should still be `listed`.** Spokeo needs the emailed confirmation link clicked, and the spike does not read mail. The `removed` outcome in the dry run comes from a fake broker that removes instantly; that is a fixture, not a finding. A real `removed` needs a second re-fetch after confirmation (the spec's T+14).
- **Whether a confirmation email is required** is recorded as `awaitingEmailConfirmation` from the result page text only. The repo's Spokeo guide (`src/data/optOutGuides.json`, last verified 2026-10-05) says the form has an "I'm not a robot" check, then an email whose link must be clicked within 72 hours. That is documentation, not a measurement here.
- **`X-Browser-Ms-Used`** is read from page responses if one carries it; otherwise `browserMsUsed` is `null`. Cloudflare returns that header on its Browser Run API responses, which this script does not call. Browser Run is untested here (no credentials). `MPT_SPIKE_CDP_URL` makes the script attach to a remote browser over CDP, also untested. Until it is measured, `estimatedBrowserCostUsd` is wall-clock time at $0.09 per browser-hour, an estimate and not a bill.
- Local Chromium time is not Browser Run time. Cost per attempt from a local run is only an order of magnitude.

## What a production version would need that this does not have

- Discovery of the listing (the spike is handed a URL), via a paid search API plus page confirmation, not broker-search scraping.
- Reading the confirmation email: per-case alias, Email Worker, link parsing, clicking it inside the rate limit.
- A second verification signal and the T+14 / T+30 / monthly re-checks, run on a scheduler.
- Per-case signed authorisation before any submit; evidence in encrypted storage with a retention rule and Privacy wording that matches.
- A versioned recipe per broker, auto-disable after three `blocked`/`unknown` outcomes, per-broker rate limits enforced by a queue, and a human queue for CAPTCHA / ID steps.
- Real selectors, recorded fixtures of the real form, and a way to notice when the form changes.

## Live result (fill in)

| | |
|---|---|
| Date / who ran it | |
| Listing URL used (test identity only) | |
| Outcome (`listed` / `removed` / `blocked` / `unknown`) and reasons | |
| A: submitted unaided? | |
| B: verdict from re-fetch, and the two screenshots | |
| Wall-clock ms / `browserMsUsed` / estimated cost | |
| Confirmation email required, and what it asked for | |
