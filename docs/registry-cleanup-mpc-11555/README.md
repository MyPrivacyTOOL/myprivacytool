# MPC-11555 registry cleanup (2026-11-27)

Registry only (Notion data source 40c28547-eaa7-81c6-a953-000b18c5b905). No Evidence Key, Row Type, title or formula was changed.

- `write-log.jsonl`: every write (Hexagon ID, page, field, old, new, reason). Round 1: 12 writes. Round 2 (`"round":2`): 84 writes. Round 3 (`"round":3`, 2026-11-28): 141 writes. Both read back from the API afterwards. Re-running is safe: skip any line whose current value already equals `new`.
- `arrival-left-blank.csv`: 20 data points still without an Arrival class, with the reason.
- `access-build-status-left-blank.csv`: 207 data points still without Access and Build Status, with the reason.

## Result
1. Arrival class: 3 of 66 set (382, 366, 359: same Channel Key and Evidence Key as a row whose class comes from the catalogue). 63 left blank. All 66 have a blank Catalogue Code, so §4 ("take it from the catalogue item") has nothing to read. 42 of the 66 also have no Channel Key.
2. Channel Key: 9 of the 11 listed rows changed (179 and 177 were already telegram). Decided per row from the catalogue code: 184, 190, 196 to x; 176, 178 to telegram; 211 to linkedin; 241 to github; 94, 104 to email (email-domain-record is one of the 7 EMAIL_HEXAGONS in code; email.web_archive looks up the address). The Channel column (group) on 184, 190, 196, 176, 178, 94, 104 still shows the old group and was not touched.
3. Access + Build Status: 0 filled. All 207 have a blank Catalogue Code.

## Export check
`node scripts/export-registry-catalogue.mjs --data-point-rows=655 --expect-published=650 <rows>`: 650 published + 5 excluded = 655. Count unchanged. The regenerated `hexagons-366.json` was NOT committed (registry-only task).

## Follow-ups (the first two are now done or in their own PR)
- `catalogue.test.mjs` pins per-channel counts (web 109, telegram 47, email 30, general 120). A fresh export gives web 104, telegram 49, email 28, general 80. Part of that is older drift: about 38 `reg-*` items already have a real Channel Key in the registry but still read `general` in the committed JSON.
- `Overlap Channels` was stale after the moves: recounted in round 2 (above).

## Round 2 (owner instructions, same day)
- **Overlap Channels recounted** with `scripts/recount-registry-overlap.mjs` over all 662 rows: the Channel Key moves had left 32 rows with a stale static count (Breadth divergence 0 -> 32). 32 writes; the second run prints `rows to write: 0` and Breadth divergence is 0 rows again. No formula was touched.
- **Arrival class: 43 more set, 20 left blank.** Judged from each row's own title and evidence, one-line reason in the log (A 1, B 17, C 3, D 22). Rows that moved up the footpath: 21 (A, B, C). The 22 D rows were already sorting as D; they are now deliberate rather than a default. The 20 blank rows are genuinely ambiguous (no capture path, or the same key is A and B on the same channel) and are listed with the reason.
- **Channel group updated on 9 rows**, not 7: 184, 190, 196, 176, 178, 94, 104 as asked, plus 211 and 241, which had the same contradiction (Channel Email, Channel Key linkedin / github).
- Export re-run: 650 published + 5 excluded = 655. The regenerated JSON is still not committed here.

## Round 3 (2026-11-28): the registry now agrees with the approved catalogue

Owner approved: fix the registry side of the arrival-class disagreement, and list the next two review items.

- **136 approved items aligned.** The registry's Arrival class differed from the approved catalogue on 136 items (108 were A in the catalogue and B in the registry, mostly the web hexagons; 9 C to A, 2 D to A, 7 C to B, 4 B to D, 6 B to C). The rules page (section 4) takes the class from the catalogue item, and the approved web hexagons are A 77, B 1, C 4, so the registry was wrong. Each row was set to the catalogue's class: one field per row, 136 writes, all in `write-log.jsonl`. Nothing on the site changes from these (approved items keep their class).
- **5 of my own classifications corrected.** I had copied the registry's wrong B as precedent. The approved classes of the same Channel Key and Evidence Key are A: 359 (referrer), 361 (cookies), 366 (Telegram forward origin), 382 (motion sensors); 360 (campaign parameters) is the same family. All five are now A. The exporter then moves those five catalogue items from B to A with new codes (regenerated in the same PR).
- **Check after the writes:** 141 of 141 rows at target, the only field changed is Arrival, Evidence Key / title / Row Type / Decision / Channel Key / Overlap Channels unchanged, Breadth divergence 0. Registry vs catalogue: 0 approved items differ; 25 registry-sourced items differ, namely the 20 left blank on purpose (D in the catalogue) and these 5 until the regeneration lands.
- `arrival-moved-up-review.csv`: the 24 items that left D (A 6, B 15, C 3) with how each was decided and a one-line reason, for the owner's spot-check. The 22 set to D and the 20 left blank are not in it: they already sorted last.
- `duplicate-candidates.csv`: the 43 pairs of published rows that share a Channel Key and an Evidence Key, with my call (23 likely duplicate, 7 overlap and needs a look, 9 distinct, 4 kept by the owner as near-title imports). Judged from titles only. Nothing was merged, archived or dropped: dropping one changes the published count.

## Decision on the duplicate candidates (2026-11-29, owner, MPC-11654)

All 43 pairs in `duplicate-candidates.csv` are **kept**. The rows carry different information, similar or additional, and are not real duplicates. We do not yet know what each will tell us or whether it is a risk, but we record it. Nothing was dropped, merged, archived or renamed, and the published set stays at 650 (the 627 scenario is not taken). The `my_call` column is my title-level first pass and is superseded by the new `owner_decision` column. Do not re-raise these pairs as duplicates: a row is a duplicate only when the owner has shown it is the same field on the same channel with nothing extra. Recorded on the registry rules page (section 1) and on MPC-11654 (closed).

One thing worth knowing if a pair is ever re-opened: in 20 of the 23 "likely duplicate" pairs the registry-only row has no Reveals text, no Source URL, no Access and no Build Status, so compare it against its source description first. Example, discord / group_membership: row 433 (`dc.member`) reveals nickname, roles, join date, boosting and permissions in the server where the command runs; row 317 has no description and may mean the list of public servers a person is in, which would be a different field.

## Round 4 (2026-11-29): 14 Channel Keys the owner approved
The owner said yes to the 14 high-confidence rows of `channel-key-proposal.csv` (214, 222, 230, 240, 244, 262, 263, 291, 293, 323, 325, 333, 335, 336). Each got its Channel Key and nothing else (read back: 14 of 14 at target, no other field changed). The other 15 rows of the proposal (5 medium, 10 low) were not approved and stay blank. Blank Channel Keys on data points: 80 to 66.

- Overlap recount: 15 Overlap Channels values rewritten (reddit joined `username`, 13 to 14 channels). Second run prints rows to write: 0. Breadth divergence 0.
- Catalogue regenerated from a fresh registry pull: the 14 items moved off Cross-channel onto their channel and took its group. Published count 650; arrival mix A 251, B 266, C 82, D 51, unchanged. A re-run changes nothing.
- 29 lines added to `write-log.jsonl` (round 4).

## Round 5 (2026-11-29): 5 more Channel Keys the owner approved
The owner said yes to the 5 medium-confidence rows of `channel-key-proposal.csv`: 281, 282, 286 (phone), 306 (sms) and 349 (whatsapp). Each got its Channel Key and nothing else (read back: 5 of 5 at target). The 10 low-confidence rows are not approved and stay blank. Blank Channel Keys on data points: 66 to 61.

- Overlap recount: none needed (rows to write: 0; none of these keys moved an Evidence Key's channel count). Breadth divergence 0.
- Catalogue regenerated from a fresh registry pull. Published count 650; arrival mix A 251, B 266, C 82, D 51. A re-run changes nothing.
- 5 lines added to `write-log.jsonl` (round 5).

## Round 6 (2026-11-29): the last 10 Channel Keys the owner approved
The owner said yes to the 10 low-confidence rows of `channel-key-proposal.csv`: 243 (github), 249 (instagram), 260 (zalo), 290 (phone), 305 and 307 (sms), 324 and 326 (x), 334 and 339 (kakaotalk). Each got its Channel Key and nothing else (read back: 10 of 10 at target). The evidence for these is the Data Sources label and field name only; the titles do not name the platform. Every proposed key is now decided: 29 of 29 written, with rows 289, 328 and 346 (MPC-11725) excluded. Blank Channel Keys on data points: 61 to 51.

- Overlap recount: 5 Overlap Channels values rewritten (zalo joined `status_message`, 4 to 5 channels). Second run prints rows to write: 0. Breadth divergence 0.
- Catalogue regenerated from a fresh registry pull. Published count 650; arrival mix A 251, B 266, C 82, D 51. A re-run changes nothing.
- 15 lines added to `write-log.jsonl` (round 6).

## Round 7 (2026-11-30, MPC-11725): the three web Channel Keys
The owner asked for the three rows that sat under `web` with another channel's source to be fixed. Decided per row from the Data Sources label, the field name and the Wipe Protocol text, which all name the channel: 289 Network Type to `phone`, 328 Profile Website to `x`, 346 Website to `whatsapp`. Only the Channel Key was changed, as MPC-11725 requires. I first moved the Channel group too (as with the nine moves in round 1) and then reverted it to Web Scan: both steps are in the log, and the net change is the Channel Key alone. The registry Channel still reads Web Scan on these three rows; moving it to match is a separate yes or no for the owner. Read back: 3 of 3 Channel Keys at target, nothing else changed except Overlap Channels.

- Overlap recount: 6 Overlap Channels values rewritten (`profile_links` 3 to 4 on rows 606, 346, 328 and 250; `connection_type` none to 2 on rows 8 and 289). Second run prints rows to write: 0. Breadth divergence 0.
- The pairs web / connection_type (8, 289) and web / profile_links (328, 346) are no longer same-channel pairs. As rules section 12 says, the keys behind these counts came from title matching and are unverified, so the new breadth figures are not evidence.
- Catalogue regenerated from a fresh registry pull. Published count 650; arrival mix A 251, B 266, C 82, D 51, unchanged. A re-run changes nothing.
- 15 lines added to `write-log.jsonl` (round 7), including the 3 that revert the Channel group.

## Round 8 (2026-12-01, MPC-11725): the Channel group on the three rows
The owner approved moving the registry Channel group to match the corrected Channel Keys: 289 to SMS / Phone Call, 328 to Social Media (IG/FB/X/TikTok), 346 to WhatsApp (it had been reverted to Web Scan in round 7). Read back: 3 of 3 at target, nothing else changed; recount rows to write 0, Breadth divergence 0. The catalogue is unchanged (it follows the Channel Key, not this field), published 650. 3 lines added to `write-log.jsonl` (round 8).

## Round 9 (2026-12-01): the owner spot-check of `arrival-moved-up-review.csv`
All 24 items were checked against the rules section 4 definitions and the approved items on the same keys. 23 hold. One changed: row 377 (LinkedIn Custom URL Cross-Platform Leakage) went from B to D. Every approved LinkedIn item is C (sign-in) or A (a comment), none is a public lookup; the row has no channel key and its same-key siblings are D, so a public LinkedIn lookup is not a baseline path. The owner approved the change. Read back: only that field changed on that row; recount rows to write 0, Breadth divergence 0.

- The review list now has 23 items (A 6, B 14, C 3); row 377 is removed because it is D again.
- Catalogue regenerated from a fresh registry pull: published 650; arrival mix A 251, B 265, C 82, D 52. A re-run changes nothing.
- 1 line added to `write-log.jsonl` (round 9).
