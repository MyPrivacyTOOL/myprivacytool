# MPC-11622: Telegram exposure score launch pack (`exposure-tier-1`)

Status 2026-11-28: the score module is merged and deployed (PR 951). The new report text is **hidden**: it shows only when `TELEGRAM_EXPOSURE_DISPLAY="on"` on the social-listeners Worker, and that is not set. Baseline scan only acts for allow-listed test accounts (`PROBE_TELEGRAM_IDS`) unless `TELEGRAM_SCAN_SCOPE="all"` (not set), so the first people to see it are test accounts.
This file is what Chris needs to decide whether to flip it. Fixtures and the model: `docs/exposure-tier-1-telegram-fixtures.md`.

## 1. Checks done on the copy, and what is NOT done

Done (mechanical, asserted in `workers/social-listeners/exposure-report.vitest.ts`):
- No field that did not come back is called protected, clear, safe, fixed or hidden. The required sentence (rules page section 4) is present, word for word, after the "Not returned" lists it explains.
- Score and count side by side (`Telegram exposure 62 · 14 of 25 fields returned`); the count is unweighted and always there.
- Stacked bar as two labelled numbers (Always sent / Your settings) with the required note; position in the achievable range; no Low/Medium/High label (the web bands are not valid with a floor of 35).
- Fix list ordered by points recoverable, with the total (`27 points from 6 settings you can change`).
- The one sentence for the method change, with the old number shown as "previous method".
- Longest possible report with the flag on: 3,315 characters including the footprint hint (Telegram limit 4,096). Pinned by a test.
- Review of the first render found and fixed three defects before launch: the required sentence had no referent, the floor was stated twice, and "you can change" was doubled in the fix-list heading.

**Not done:**
- The swarm run on this copy. No swarm was run in this session.
- The **real-people check**. It needs real people and is Chris's. Nothing here claims it happened.
- Status 2026-11-30: the owner approved the flag flip and the web wording in the session chat. The real-people check is still not recorded as done, so the flip goes ahead without it, on the owner's approval. It reaches allow-listed test accounts only.
- Status 2026-12-01: the owner then decided to switch real users on (`TELEGRAM_SCAN_SCOPE="all"`, see `docs/telegram-rollout-gates.md`), so the exposure text also reaches real senders from that merge.

## 2. What users will see (rendered by the real code)

**P09: owner example: 14 returned** (the exposure block, which replaces the old "Telegram risk" header; the per-class lists follow unchanged, then the "Not returned" sentence)

```text
Telegram exposure 62 · 14 of 25 fields returned
▓▓▓▓▓▓▓▒▒▒▒▒········
Always sent: 35 of 100. This part is the platform, not your settings.
Your settings: 27 more. This part depends on settings you can change.
Exposure is the share of the risk in these 25 fields that reached this bot, each field weighted low 1, medium 2 or high 3. The count shows how many fields came back, unweighted. Telegram always sends 8 of the 25 fields.
Position: 42% of the range you can change (0% = nothing changeable is exposed, 100% = all of it is; the lowest possible score is 35).

27 points from 6 settings you can change. Biggest first:
  Birthday: 6 points
  Extra @usernames: 6 points
  Profile photo: 6 points
  Older profile photos: 6 points
  Emoji status: 2 points

Your number reads 62 now instead of 47% because the score now weighs each of 25 fields by how risky it is, where it used to count every field the same; nothing about your account changed (previous method: 14 of 30 = 47%).

[... per-class lists as today ...]

About "Not returned" above: This field did not come back in this scan. That can mean your settings hid it, or that you never filled it in - a single scan cannot tell the difference.
```

**P08: unit-test profile (baseline-scan.vitest.ts CHAT)** (the exposure block, which replaces the old "Telegram risk" header; the per-class lists follow unchanged, then the "Not returned" sentence)

```text
Telegram exposure 48 · 11 of 25 fields returned
▓▓▓▓▓▓▒▒▒▒··········
Always sent: 29 of 100. This part is the platform, not your settings.
Your settings: 19 more. This part depends on settings you can change.
Exposure is the share of the risk in these 25 fields that reached this bot, each field weighted low 1, medium 2 or high 3. The count shows how many fields came back, unweighted. Telegram always sends 8 of the 25 fields.
Position: 20% of the range you can change (0% = nothing changeable is exposed, 100% = all of it is; the lowest possible score is 35).

19 points from 4 settings you can change. Biggest first:
  Birthday: 6 points
  Profile photo: 6 points
  Bio: 4 points
  Photo fingerprint: 4 points

Your number reads 48 now instead of 37% because the score now weighs each of 25 fields by how risky it is, where it used to count every field the same; nothing about your account changed (previous method: 11 of 30 = 37%).

[... per-class lists as today ...]

About "Not returned" above: This field did not come back in this scan. That can mean your settings hid it, or that you never filled it in - a single scan cannot tell the difference.
```

**P01: all-off** (the exposure block, which replaces the old "Telegram risk" header; the per-class lists follow unchanged, then the "Not returned" sentence)

```text
Telegram exposure 35 · 8 of 25 fields returned
▓▓▓▓▓▓▓·············
Always sent: 35 of 100. This part is the platform, not your settings.
Your settings: 0 more. This part depends on settings you can change.
Exposure is the share of the risk in these 25 fields that reached this bot, each field weighted low 1, medium 2 or high 3. The count shows how many fields came back, unweighted. Telegram always sends 8 of the 25 fields.
Position: 0% of the range you can change (0% = nothing changeable is exposed, 100% = all of it is; the lowest possible score is 35).

Nothing you can change came back in this check.

Your number reads 35 now instead of 27% because the score now weighs each of 25 fields by how risky it is, where it used to count every field the same; nothing about your account changed (previous method: 8 of 30 = 27%).

[... per-class lists as today ...]

About "Not returned" above: This field did not come back in this scan. That can mean your settings hid it, or that you never filled it in - a single scan cannot tell the difference.
```

## 3. Flip runbook (Chris only: production switch, held)

Preconditions: the real-people check is recorded (waived by the owner on 2026-11-30, see section 1); the wording in section 5 is approved (or replaced); the decisions in section 6 are made.

The change is one line in `workers/social-listeners/wrangler.toml`, in `[vars]`, after `TELEGRAM_FIX_WIZARD = "on"`:

```toml
# MPC-11622: show the tier-weighted exposure score (exposure-tier-1) in the baseline report. Only acts for senders in PROBE_TELEGRAM_IDS unless TELEGRAM_SCAN_SCOPE="all" (not set).
# Rollback: set "off" (or delete this line) and deploy. report.exposure is stored either way.
TELEGRAM_EXPOSURE_DISPLAY = "on"
```

Open it as a PR, add the PR to `docs/HELD_PRS.md`, and merge only on Chris's word. After the deploy, send "scan me" from an allow-listed account and check the report starts with `Telegram exposure`. Rollback: revert that PR.

## 4. Fix wizard and re-check

`RISK_VERSION` is still `risk-count-1`, so existing baselines stay comparable with re-checks. With the flag on, the "Scan again" message adds one line: `Changes this re-scan saw: 1 of 4 settings changed.` It counts only changeable settings that the re-scan saw go from returned to not returned. It never reads the "I fixed it" tick or the self-confirmed items (tested: a self-confirmed fix with no observed change reads 0 of 4), and it is not an input to the exposure score. With the flag off the message is unchanged.

## 5. Proposed wording for "how the Telegram score works" (DRAFT, needs Chris; not published)

The approved web page (`/how-we-calculate-your-score`, `src/pages/ScoreMethod.tsx`) is category-weighted and any change to it needs Chris, so nothing was edited there. Proposed text for a Telegram section or page:

> **Your Telegram exposure score.** Telegram tells a bot about 25 things about you. We give each one a risk level: low counts 1, medium 2, high 3. Your exposure is the weight of the things that reached the bot, as a share of the weight of all 25, so the same settings always give the same number. Next to it we always show how many of the 25 came back, with no weighting, so you can check us.
> Eight of the 25 are sent with every message, whatever you do. That part is Telegram's, not your settings, and it is why the lowest possible score is 35, not 0. The other 17 depend on your privacy settings.
> A field that did not come back may be hidden by your settings, or may be one you never filled in. One scan cannot tell which, so we never call it protected or safe. We only say a setting changed when a later scan sees it change.
> Telegram's number is only for Telegram. It is not comparable with a web or email number, and we never add or rank them.

## 6. One method: done (web and email are channel definitions on `shared/exposure`)

The owner decided on the MPC-11622 row (2026-11-28) that `shared/exposure/` (`exposure-tier-1`) is THE shared method. The web and email phase has landed: PR 958 (squash `b4a3ebc`, deploy green) added `channels/web.js` (47 observable data points, floor 76), `channels/email.js` (6 built checks, floor 40), `scope.generated.js` (built from the registry and the approved catalogue tiers, so no 310 KB catalogue import in a Worker), fixtures and tests (13 web and 11 email profiles), and `docs/exposure-tier-1-web-email-fixtures.md`. The duplicate `scoreV3` engine from PR 950 is gone; its data and tests moved over. Telegram, web and email now all call `defineChannel` / `scoreExposure`. Nothing calls the web or email definitions yet: no page, report, bot, baseline or headline uses them. WhatsApp has no definition yet; it plugs in the same way.

Two findings from that phase that matter for any launch:
1. **The method-change sentence is true for Telegram and false for web.** `methodChangeSentence()` says the old method "used to count every field the same", which is accurate for Telegram's old `14 of 30 = 47%` and wrong for the old web score (a category-weighted 0-100). Web needs its own wording before it ships. A draft is in `docs/exposure-tier-1-copy-draft.md`; it needs the owner's approval and is not shipped.
2. **Fields a channel cannot observe are counted per channel.** Telegram treats an unobserved field as an incomplete scan (no score). Web counts "not checked" as not returned, because the registry cannot tell "found nothing" from "could not run", but a scan where nothing produced a result has no score. Email treats "not checked" as not observed, so a report with an unreachable source has no email score. The core never invents a number.

One definition still differs by design: Telegram reports position as `(exposure - floor) / (100 - floor)`, as the brief writes it, clamped at 0 below the floor. That is equal to "share of the changeable weight that came back" whenever every always-sent field came back.

## 7. Still open

1. A calibrated Telegram band, once real scores have been seen. Until then position only.
2. Any consumer of web or email scores (page, report, baseline, headline). Web still shows `exposure-v1`. Making the tier-weighted score the web headline is a separate owner-approved flip, and needs the web wording (finding 1 above).
3. The cross-channel wording (rules page section 10) must be in product copy before any multi-channel view ships.
4. The six Telegram real-user gates in `docs/telegram-rollout-gates.md` are open: the baseline scan is allow-list only, so nothing Telegram can be shown to a real person yet, whatever the score.
5. WhatsApp: no definition yet.
