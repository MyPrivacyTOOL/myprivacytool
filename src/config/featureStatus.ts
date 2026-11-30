// MPC-9836 (Chris, Decision 6, 2026-11-07): every claim for a feature that is not yet LIVE keeps its full wording but
// carries a visible status marker. THIS FILE IS THE ONLY PLACE STATUS IS SET. Flip a feature to "live" (one line) the
// day its LIVE test passes and its markers disappear everywhere. Spine: Notion "MPT > Build Spine — claims → features → tasks (v1)".

export type FeatureState = "live" | "in_build" | "planned";

export type FeatureId = "F1" | "F2" | "F3" | "F4" | "F5" | "F6" | "F7a" | "F7b" | "F8" | "F9" | "F10";

export const FEATURE_STATUS: Record<FeatureId, FeatureState> = {
  // F1 Broker lookup. LIVE test: a submitted scan lists >=5 real brokers (listed / not listed / not checked) with evidence link and opt-out guide.
  F1: "live",       // MPC-9814 (2026-11-08, director decision A): the F1 live check passed 13/13 on d5fd0d2 (run 42448559567); MyLife/Intelius guide spot-check is MPC-9897 and is not a gate
  // F2 Paid Exposure Report. LIVE test: a signed-in Basic+ account opens the full report; Free sees the free report with an upgrade prompt.
  F2: "planned",
  // F3 Accounts and Stripe billing. LIVE test: sign in, authorise a removal case, pay in Stripe Checkout the per-case price (first listing, each additional listing, per-case cap, all read from public.plans), cancel and refund per Terms section 6. MPC-11660 (2026-11-29): priced per confirmed removal, not by subscription; no price is typed in code.
  F3: "in_build",   // MPC-9817 (2026-11-08): accounts and email-link sign-in are live (live check run 42455686419 attempt 4); Stripe checkout (MPC-9819) and plan state (MPC-9818) are not, so F3 is not live
  // F4 Removal requests. LIVE test: an authorised account submits a removal to one broker and a re-check moves it to confirmed / still-listed; only a two-signal removed is billable, an unconfirmed or unknown outcome is never charged (MPC-11660, sector page section 9). Until this is live, /pricing and Terms section 6 describe removal pricing as not open and carry the F4 marker.
  F4: "planned",
  // F5 Dark-web and breach monitoring. LIVE test: a paid, verified account sees breaches in the report and gets an alert email on a new breach.
  F5: "planned",
  // F6 Business and team scanning. LIVE test: an admin invites 3 employees, two authorise scans, admin sees a team summary with broker results.
  F6: "live",       // MPC-10612 (2026-11-26): the business live check passed on the PRODUCTION Worker (run 45767549136: 3 invited, 2 authorised, summary for those two only, third has no data, withdraw deletes, cleanup); /business, /business/team and /business/join answer 200. Team scanning is live. Removals, monthly scan, alerts, API and SSO are NOT built: those markers are pinned "In build" in Business.tsx and EnterpriseIncludes.tsx (MPC-9825 owns them)
  // F7a Alice / channel wording. LIVE test: confirmation email and FAQ say the same about replies; each /start channel is true as worded.
  F7a: "live",      // MPC-9850 / CK-9912 (2026-11-08): every sentence in docs/alice-channel-wording-mpc-9826.md checked true; Telegram round-trips (run 42474106577: in 11:04:30.98Z, reply out 11:04:37.51Z, 8080 ms); hello@ monitored (Chris, MPC-9849)
  // F7b Alice conversation. LIVE test: a reply to a real report email gets an Alice answer in the same thread; each channel round-trips a test message.
  F7b: "planned",
  // F8 Legal pages and policy accuracy. LIVE test: every sentence in Privacy 2.3, Cookies and Terms 6 is true of the code; /accessibility and /gdpr-rights render and are in the footer.
  F8: "in_build",
  // F9 Hexagon catalogue and Journey. LIVE test: no "46" claim anywhere; "54 run in the scan" everywhere and no catalogue total (MPC-11541); /footprint/ carries a Sample-data marker; Journey badges are true.
  F9: "live",       // MPC-9832: LIVE test passed on the deployed site 2026-11-07 (no 46 claim, one count sentence on 4 pages, /footprint/ Sample-data marker from MPC-9831, 8 true Journey badges)
  // F10 Report delivery and storage. LIVE test: /start states what arrives and when, matching a real scan submitted from the live site.
  F10: "live",      // CK-9848 (2026-11-08): LIVE test passed on the deployed system: three timed runs (13:35, 14:45, 18:24 HKT) match /start (confirmation in 2.1-2.6 s; report 4-5 min after the confirm click; delivered event +2.2-2.5 s); scans record purged at 30 days (pg_cron mpt-purge-expired-scans)
};

// MPC-9826 (F7a): per-channel state for the /start channel cards, same vocabulary and same rule as FEATURE_STATUS: this map is the ONLY place a
// channel's state is set, and /start reads it (src/pages/Start.tsx). "live" = a real message round-trips today; anything else shows its marker and the
// card is not a link. Flip one line the day the channel's adapter passes its LIVE test.
export type ChannelId = "web" | "telegram" | "email" | "whatsapp" | "messenger" | "instagram";

export const CHANNEL_STATUS: Record<ChannelId, FeatureState> = {
  web: "live",              // /scan runs in the browser today
  telegram: "live",         // MPC-9850 / CK-9912 (2026-11-08): LIVE test passed on the deployed system, Telegram round-trip check run 42474106577 (message in -> reply out 8080 ms, budget 60000 ms)
  email: "live",            // the report email is sent; a reply reaches a person (not Alice: that is F7b, planned)
  whatsapp: "planned",      // adapter is a stub; /wa only redirects back to /start
  messenger: "planned",     // stub
  instagram: "planned",     // stub
};

// MPC-9832: the eight /journey steps. One line per step; flip to "live" the day that step works end to end for a visitor.
// States come from the code, not the page copy (evidence per step is in the MPC-9832 pull request):
//   1 Know           live      the free scan runs in the browser and renders the hexagons
//   2 Baseline       in_build  "Is this you?" confirmation exists (MPC-9813); no dated snapshot or Identity Baseline is stored
//   3 Erase          in_build  /opt-out-guides is live (manual opt-out); removal requests are not built (F4)
//   4 Clean baseline planned   no timestamped clean baseline; monitoring is sample data only (F5)
//   5 Go agentic     planned   /ai-access-check is a waitlist form, no agent inventory exists
//   6 Agent footprint planned  nothing in the code (F6)
//   7 Agent passport planned   nothing in the code (F6)
//   8 Agent trust    planned   nothing in the code (F6)
export type JourneyStepId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const JOURNEY_STEPS: Record<JourneyStepId, FeatureState> = {
  1: "live",
  2: "in_build",
  3: "in_build",
  4: "planned",
  5: "planned",
  6: "planned",
  7: "planned",
  8: "planned",
};
