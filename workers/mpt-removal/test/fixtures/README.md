# Fixtures: SYNTHETIC, not recordings

MPC-11668 asked for recorded fixtures. No real broker page has been recorded: the MPC-11665 spike (which would record them) has
not run, and CI has no live network by design. These files are small hand-written pages that mimic the *shape* a verify() check
reads (a profile that mentions the person, a "gone" page, a CAPTCHA wall, search results). The "gone" wording is a placeholder
that matches the `GONE_MARKERS` in each recipe, which are also placeholders.

Replace them with real captures (HTML saved by the spike, search results saved as JSON) before anyone relies on a verdict from a
live broker. The person is the synthetic "Jane Testperson", Springfield, IL; no real person's data is here.
