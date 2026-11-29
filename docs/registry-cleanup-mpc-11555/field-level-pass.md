# MPC-11654 field-level pass on the 43 same-channel, same-key pairs

Read-only. No registry row, title, Evidence Key, Row Type or formula was changed, and nothing was dropped, merged or archived. The published set stays at 650. Per-pair detail is in `field-level-pass.csv`.

Owner rule (2026-11-29): keep both rows when they differ in any way. Overlap is wanted.

## What was asked and what was found

The ask was to find each registry-only twin's original description in the Notion discovery and OSINT source pages, compare field and channel, and write a verdict with evidence.

**No such description exists.** None of the 25 registry-only twins that were searched has its own description in any Notion discovery, OSINT, Gap Analysis or audit page, and none has text in its registry page body or Reveals. What each twin has is a provenance label (Data Sources: "Standard <channel> API/OSINT" or "Manual Discovery") and a template Wipe Protocol line. The shared Evidence Keys were assigned by title match on 2026-11-27 (MPC-11493), so a shared key is not evidence of the same data.

So every verdict below compares the approved row's source text (Full Discovery, Signal Registry, Channel Signal Availability pages) with the closest source text for the twin's field name, class and channel. The source pages are unverified drafts, mostly from search summaries.

## Result

| Verdict | Pairs |
|---|---|
| true duplicate, proven | 0 |
| overlap (related, differs in granularity, access path, class or object) | 32 |
| distinct (different field, party or channel of origin) | 10 |
| mixed (sms phone_number: 300 overlap, 301 distinct) | 1 |

Pair shape: 31 approved + twin, 6 approved + approved, 5 twin + twin (no approved partner), 1 approved + two twins.

Under the owner's rule all 43 stay.

## Where a duplicate is still plausible (12 pairs, "same field likely, unproven")

These share a field name or source path with the approved row and no difference was found, but the twin has no description to prove it. The strongest is telegram `where_forwards_come_from` (147 / 366). The others: fax 267 / 525, phone carrier 284 / 522, reddit account_age 215 / 217, sms message_text, message_time and message_attachments, sms phone_number 300, x private_account 194 / 330, and the owner-kept douyin 224, phone 279 and wechat 255. If the owner ever wants these re-opened, the evidence that would settle them is the twin's original import text, which is not in Notion.

## Findings worth a separate decision (not acted on)

- **Channel Key looks wrong on three twins.** 289 Network Type has a phone-channel source, 328 Profile Website an X source, and 346 Website a WhatsApp source, yet all three carry Channel Key web. That is why web connection_type and web profile_links are not true same-channel pairs. Moving a Channel Key changes overlap counts and the breadth formulas, so it needs its own recount.
- **Five pairs have no approved partner:** reddit account_age, web profile_links, web web_archive_snapshots, discord profile_colour, twitch message_text. Neither row is in the catalogue as approved.
- **Shared catalogue code on kept twins.** Registry rows 224, 255 and 225 carry the same Catalogue Code (`dy.ids`, `wc.openid`, `nv.id`) as their approved rows 649, 646 and 652. This came from the earlier gap-analysis backfill. The exporter treats them as registry-only items, so the published data is unaffected.
