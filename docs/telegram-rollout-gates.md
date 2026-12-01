# Telegram real-user rollout: decisions and gates (MPC-7891 / 7892 / 7893 / 7894)

**Real users are ON from the merge of the MPC-11622 scope PR (owner decision 2026-12-01, see "Owner decision, 2026-12-01" below).** Before that, `TELEGRAM_SCAN_SCOPE` was not set in `wrangler.toml`. Source of the gates: `docs/telegram-fix-wizard.md` ("Real-user release gates").

## Owner decisions recorded 2026-10-27 (given in the MPC-7893 session; Chris to confirm if someone else holds this authority)
- **Retention: 90 days** for scan snapshots, DEEP jobs and results, and what depends on them (fix-wizard rows, dashboard links and sessions). Enforced by `expires_at` on every row and a daily pg_cron purge (`mpt-purge-expired-profile-snapshots` 19:50 UTC, `mpt-purge-expired-deep-data` 19:55 UTC, `mpt-purge-dashboard-credentials` 19:40 UTC). The bot-wide probe logs are not covered.
- **Wording:** keep the current English wording, **after a legal review**. The review is NOT done; real users stay off until it is recorded.
- **Sender ids:** plain Telegram ids for now (explicit written decision for gate 3), with HMAC built before any wider launch.

## Gate status (what must be recorded on the MPC-7891 / MPC-7894 Notion pages before switching on)
| # | Gate | Status |
| --- | --- | --- |
| 1 | Wording and legal pass (report, consent text, wizard copy, the 5 "cannot be checked yet" items) | OPEN: approved to proceed only after the review |
| 2 | Retention 90 days in the policy; deletion on request tested against a real request | Retention DECIDED and scheduled. Deletion test (`STOP` / `delete my data`) on a real account: OPEN |
| 3 | Plain ids replaced by HMAC, or an explicit decision to keep them | DECIDED: keep plain for the first real users; HMAC before wider launch |
| 4 | Guides reviewed on a real client; paid-plan copy approved | Guide review recorded (iPhone 14, 27 Oct 2026); paid-plan copy approval: OPEN |
| 5 | `PROBE_MODE` is not `all` at launch (probe logs are not covered by STOP) | OPEN: check the live value, which is a secret, so the owner confirms |
| 6 | Language plan for non-English users | OPEN: copy is English only |

## Owner approval, 2026-11-30 (Chris, in the MPC-11622 session chat)
The owner approved "the six Telegram gates" as decisions. This records the approval; it does not change the status column above, which is evidence-based:
- Gate 1 (legal review): approved, but the review itself is still not recorded as done.
- Gate 2 (deletion test on a real account): approved, but the test itself is still not recorded as done.
- Gate 3: unchanged (plain ids for the first real users; HMAC before a wider launch).
- Gate 4 (paid-plan copy): approved; guide review was already recorded.
- Gate 5: repo evidence now exists. `workers/social-listeners/wrangler.toml` sets `PROBE_MODE = "off"` as a plain var, and `probe-erase.vitest.ts` fails if that line changes, so a deploy cannot leave it on `all`.
- Gate 6 (language plan): approved; the copy is still English only.
**Not done by this approval: `TELEGRAM_SCAN_SCOPE` is still not set.** Switching real users on is a separate production switch and needs its own explicit owner word. The exposure flag (`TELEGRAM_EXPOSURE_DISPLAY`) is independent of it and only reaches allow-listed test accounts while the scope is unset.

## Owner decision, 2026-12-01 (Chris, in the MPC-11622 session chat): switch real users on
The owner said "Yes, switch on" and then "Switch on" for `TELEGRAM_SCAN_SCOPE="all"`, after being told in the same session which gates were still open. This records the decision and the facts at that moment; it does not mark any gate done.
- Gate 1 (wording and legal pass): NOT recorded as done.
- Gate 2 (deletion on request tested against a real request): NOT recorded as done. Retention (90 days) is decided and scheduled.
- Gate 3: decided, plain ids for the first real users; HMAC before a wider launch.
- Gate 4: guide review recorded (iPhone 14, 27 Oct 2026); paid-plan copy approval NOT recorded.
- Gate 5: `PROBE_MODE = "off"` is pinned by `probe-erase.vitest.ts`.
- Gate 6: English only.
- The real-people check on the new exposure text was not done either; the exposure text is on (PR 999) and now reaches real senders too.
What changes for a real sender: any private, non-bot sender who completes the consent step can get the baseline report and `/fix`. DEEP and the dashboard link stay allow-list only. They can send `STOP` to delete their data; stored data expires after 90 days.
**Watch the first real senders** (the report arrives, STOP works, nothing is sent to anyone else). Rollback: delete the `TELEGRAM_SCAN_SCOPE` line in `workers/social-listeners/wrangler.toml` and deploy.

DEEP (MPC-7892) and the dashboard link (MPC-7893) stay allow-list only whatever the scope switch says.

## Switching on (only when gates 1, 2 (test), 4, 5 and 6 are recorded)
Add `TELEGRAM_SCAN_SCOPE = "all"` under `[vars]` in `workers/social-listeners/wrangler.toml`, merge (auto-deploys the Worker), then watch the first real senders. `TELEGRAM_BASELINE_SCAN` and `TELEGRAM_FIX_WIZARD` must be on. Rollback: delete the line and deploy. A user can always send `STOP` to delete their data.
