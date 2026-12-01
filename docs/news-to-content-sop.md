# News-to-content SOP (corrected 2026-12-01)

Replaces the 2026-11-30 version written by the hub agent (MyPrivacyToolClaw, vault file
`decisions/news-to-content-workflow-process-consented-2026-11-30.md`, Notion page "MPT Marketing > News-to-Content
Workflow SOP"). That version was right about the idea (a news story becomes tracked content tasks) and wrong about
how this site, the channels and the task queue actually work. Every correction below was checked against the code or
the docs named beside it. Anything not checked is marked **unverified**.

## 1. Who does what

| Step | Owner | Runs on its own? |
|---|---|---|
| Read the story, check relevance, list angles | Hub (myprivacytool) | Yes |
| Fact-check gate (section 5) | Hub, then Chris for anything that names a company | Hub yes; naming a company is gated |
| Create the tasks (section 3) | Hub | Yes |
| Draft blog, LinkedIn copy, brief | MYM (marketing specialist); research facts from MYR | Yes, within the $1/day cap per specialist |
| Publish anything live | Chris approves the exact text first | **No.** `docs/HELD_PRS.md`: publishing live is always held |
| Spend money, send outside email, change tokens | Chris | **No** |

"No human in the loop" applies to drafting and task upkeep. It does not cover publishing, spend, outside contact or
credentials. Those stay on the held list.

## 2. Publish path: how a blog post really goes live

There is no `content/blog` folder and no `.md` blog file. A post is two edits in `MyPrivacyTOOL/myprivacytool`:

1. **Metadata**: add an entry to `src/data/blogPosts.json` (`slug`, `title`, `excerpt`, `date`, `updated`, `author`,
   `category`, `readTime`, `guide`). The slug becomes the URL `/blog/<slug>`.
2. **Body**: for a long guide, add `src/content/guides/<name>.tsx` exporting a default component plus `sections` and `faqs`,
   and register it in `src/content/guides/index.ts` under the same slug. Short posts live inline in `blogContent` in
   `src/pages/BlogPost.tsx`.
There is no third file: `src/data/pageMeta.json` has no per-post entries (checked for the two newest guides), and
`BlogPost.tsx` builds the title, description, canonical path and optional `image` from the `blogPosts.json` entry.

Rules that the build enforces or that the page already does for you:

- The scan call to action must use `blogCtaHref(slug)` (`src/lib/blogTracking.ts`), which produces
  `/scan?utm_source=blog&utm_medium=content&utm_campaign=<slug>`. Do not hand-write UTM strings for blog links.
- `src/pages/blogWorkerCopyAccuracy.test.tsx` fails the build on copy that says the free scan searches brokers, public
  records or breaches, or that says removal or monitoring is live when it is not. A draft must pass it.
- `src/pages/BlogTracking.test.tsx` and `src/lib/blogTracking.test.ts` check view, scroll and CTA tracking.
- `scripts/generate-feed.mjs` builds the feed from `blogPosts.json`; nothing else to edit for the feed.
- Open a PR from a branch. `CI gate` is the required check. A blog PR is "publishing live", so Chris approves the text
  before the PR is merged, and the merge is never automatic for this kind of PR.

## 3. Task structure and dispatch

The daily runner (`services/agent-router/daily-task-runner.js` in the fleet repo) only wakes a specialist for a row
that has **all** of these:

- `Assigned Actor` set to that specialist's tag (MYM is `MYM (Marketing)`, MYR is `MYR (Research)`)
- `Status` = Not started
- `Approval_Level` = 1-Auto
- empty `Blocker_Reason`, and `Status_Readiness` not Needs_Info or Manual_Only
- a task ID prefix that is the specialist's own (`MYM-`, `MYR-`) or `CK-`. A row whose title starts with another fleet
  agent's prefix, such as `MPC-`, is skipped with a log line even when the Assigned Actor tag is right.

So the rule is:

- **Parent row** `MPC-nnnn`: owned by the hub. It holds the brief, the fact-check result and the approval record. It is
  never given to a specialist.
- **Child rows** `MYM-nnnn` (blog, LinkedIn copy) and `MYR-nnnn` (research brief): one per deliverable, created one at a
  time, each with `Assigned Actor` = the specialist, `Approval_Level` = 1-Auto, `Parent_Task` = the MPC row, and the
  recipe in `docs/task-creation-recipe.md` (fleet repo) followed, including FLEET-TASK-V4.2 validation.
- A Slack mention does not start a specialist. MYM and MYR have no Slack app of their own; a mention reaches the hub.
  The runner or a direct router dispatch is the only trigger.

## 4. How this relates to the existing content workers

`workers/mpt-content-producer`, `mpt-content-consumer` and `mpt-content-approval` already run a daily pipeline (see
`workers/mpt-content-consumer/README.md`): cron 06:00 HKT reads the day's topic from KV `mpt-brand-topics`, drafts copy
for X, LinkedIn, Instagram, Facebook, Pinterest and YouTube, posts it to Slack #mpt-content-approval, and an Approve
button sends it to Make.com (which publishes LinkedIn only).

News-driven content must use that pipeline, not run beside it:

- **Social copy** from a story is handed to the pipeline as a topic (a `mpt-brand-topics` entry keyed by HKT date) so it
  gets the same tone guardrails and the same Approve button. The specialists do not write a second set of social posts.
- **Blog post and research brief** are not produced by the pipeline, so MYM and MYR draft those.
- **LinkedIn** is posted by hand from the Company Page or by Make.com after approval. See
  `docs/channels/linkedin-publishing.md`. It is not posted from this repo and not by an agent.
- **X** publishing is parked (MPC-10444). The hub no longer has `x_post`. Do not promise an X thread as a published
  item; it can be a draft only.

## 5. Fact-check gate (runs before any draft is shown to Chris)

A story may be used only when the task row records all of this:

1. **Source**: the URL, the publisher and the publication date, fetched on the day, plus one short verbatim quote for
   each hard number used.
2. **Named company**: if the piece names a company as breached, the company's own notice or two independent outlets
   confirm it, with the date. Otherwise the piece says "reported" and names the outlet.
3. **Numbers**: every figure (records, dates, fines) traces to the source in item 1. Lead and revenue estimates in a
   task spec are labelled "assumption" with the basis, or left out.
4. **Product claims**: nothing says the free scan finds your data at brokers, in public records or in breaches, and
   nothing says removal or monitoring is live unless it is. The copy test in section 2 must pass.
5. **Legal tone**: no statement that a company was negligent or liable. Chris reads any piece that names a company
   before it goes anywhere.
6. **Freshness**: the date in the piece header is the real date.

The check is done by the hub and written on the parent row as a short list: source, quotes, pass or fail for each
item. A missing item means the draft goes back, not to Chris.

## 6. Spend and model limits

Specialists run on the experimental tier ($1/day each). A blog of 1,200 words plus a 1,500 to 2,000 word brief is
probably more than one specialist can finish in a day, so split the work across days or across MYM and MYR, and never
raise the cap to fit a task. An over-cap day is a report to Chris, not a reason to retry.

## 7. Measurement

GA4 events for blog views, scroll depth and CTA clicks exist (`src/lib/blogTracking.ts`). Reading results back into the
task depends on GA4 API access, which is blocked on the analytics.edit scope issue. Until that is fixed, results are
read from the GA4 interface by Chris and pasted into the parent row. Do not write "scans generated" into a row unless
the number was read from GA4 that day.

## 8. Known open items

- **Hub GitHub access (checked 2026-12-01 00:39 HKT).** The hub's own `github_list_files` tool read
  `MyPrivacyTOOL/myprivacytool` successfully: 48 entries at the repo root and 18 in `src/data`. So its token can see the
  repo and the repo name in `githubTools.js` is right. The earlier 404s were not a name problem. The cause was not found:
  the likeliest are the nonexistent `content/blog` path and a token or call fixed since, but this is untested. If a 404
  comes back, record the exact call (repo, path, branch) before asking anyone. Merging is a separate grant:
  `github_merge_pr` needs the hub's own `GITHUB_TOKEN_MYPRIVACYTOOL` (not checked here).
- **Vault copy.** The old vault file still describes the wrong blog path and an X thread. It has to be replaced from
  this document on the droplet, through the relay.
- **Scan-report endpoint.** The hub probed `mpt-scan-report.sijahtra.workers.dev`. The repo's address is
  `https://mpt-scan-report.myprivacytool.workers.dev`, and that Worker has no health route
  (`src/data/developerDocs.ts`), so a bare probe is not a valid liveness check.
