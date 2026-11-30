# MPT — Agent Identity Landscape (MPC-6959)

Scan date: 2026-09-30 (first scan, MPC-6959). Re-scanned 2026-09-30 under MPC-6972 (Quarterly Standards Re-scan & Unsourced Item Check); see section 8 for the recurring process and change log. Standards re-scanned 2026-11-29 (GitHub issue #30). Supports Phases 5–7 of the proposed MPT phase map (Perplexity MPT Strategy, section 2D):
Phase 5 = Agent Footprint, Phase 6 = Agent Passport (credentials), Phase 7 = Agent Trust Network (verification API, revocation feeds, log anchoring).

Method and limits: findings come from web search result summaries, not full-page reads of each vendor site. Many summaries are from secondary sources (blogs, aggregators). Where pricing or stage was not in the results it is marked "not found". Items marked *(background knowledge, unsourced)* were not confirmed by a source in this scan and should be checked before anyone relies on them.

The 2026-11-29 re-scan read primary data for the standards: the W3C API, the IETF Datatracker and draft text, the AP2 GitHub repository, and FIDO and Google announcement pages. Visa and Mastercard pages refused automated fetches, so their 2026 updates rest on search summaries. Rows it did not touch keep their earlier sourcing.

## 1. Players profiled (14)

| # | Player | Type | What it verifies / does | Who pays | Stage / pricing (as found) | Source |
|---|---|---|---|---|---|---|
| 1 | Okta / Auth0 | Identity provider | "Okta for AI Agents" and "Auth0 for AI Agents": Auth for MCP, agent as principal, on-behalf-of token exchange, Token Vault | Enterprises and developers | Shipping (May 2026 Auth0 release). Pricing not found | [Okta newsroom](https://www.okta.com/newsroom/articles/auth0-may-2026-product-innovations/), [Okta Secure AI](https://www.okta.com/solutions/secure-ai/) |
| 2 | Microsoft Entra Agent ID | Identity provider | First-class agent identities with Conditional Access, Governance, Identity Protection | Enterprises | Generally available. Delivered via Agent 365 (about $15 per user per month standalone, or in M365 E7 at $99) plus Entra P1/P2 | [Microsoft](https://www.microsoft.com/en-us/security/business/identity-access/microsoft-entra-agent-id), [Learn: what's new](https://learn.microsoft.com/en-us/entra/agent-id/whats-new-agent-id) |
| 3 | Visa Trusted Agent Protocol (TAP) | Payment network | Cryptographic agent identity on HTTPS requests, built on Web Bot Auth; agents register public keys in well-known directories | Merchants and issuers (implicit) | Open specification published. A live pilot with BILL and Billtrust for buyer invoice payments was announced Oct 2026 (search summary of Visa's release). Pricing not found | [Visa developer specs](https://developer.visa.com/capabilities/trusted-agent-protocol/trusted-agent-protocol-specifications), [Digital Transactions](https://www.digitaltransactions.net/visa-launches-trusted-agent-an-agentic-commerce-protocol/) |
| 4 | Mastercard Agent Pay | Payment network | Agent registration and verification; Agentic Tokens bind a payment credential to an agent with per-session and per-merchant limits | Card ecosystem | Announced Apr 2025; reported US cardholder rollout Nov 2025. Agent Pay for Machines announced Jun 2026, developer early access Oct 2026 (search summaries) | [Mastercard press release](https://www.mastercard.com/us/en/news-and-trends/press/2025/april/mastercard-unveils-agent-pay-pioneering-agentic-payments-technology-to-power-commerce-in-the-age-of-ai.html), [Mastercard Agent Pay](https://www.mastercard.com/us/en/business/artificial-intelligence/mastercard-agent-pay.html), [Agent Pay for Machines](https://www.mastercard.com/us/en/news-and-trends/press/2026/june/mastercard-launches-agent-pay-for-machines.html) |
| 5 | Google AP2 | AI lab / protocol | v0.2: two signed mandate types (Checkout, Payment), secured as SD-JWTs, proving the purchase was authorised. The Sep 2025 launch described Intent, Cart and Payment mandates as W3C Verifiable Credentials | Ecosystem (protocol is open) | Announced 2025-09-16 with 60+ partners; open protocol | [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/announcing-agents-to-payments-ap2-protocol), [ap2-protocol.org](https://ap2-protocol.org/), [v0.2 specification](https://github.com/google-agentic-commerce/AP2/blob/main/docs/ap2/specification.md) |
| 6 | Cloudflare (Web Bot Auth) | Infrastructure | Signed-agent verification using HTTP Message Signatures (RFC 9421); foundation for Visa TAP and Mastercard Agent Pay | Site owners | Proposal May 2025; Visa/Mastercard collaboration announced 2025-10-24 | [PPC Land](https://ppc.land/cloudflare-partners-with-visa-and-mastercard-to-secure-ai-agent-shopping/), [Finextra](https://www.finextra.com/blogposting/29617/deep-dive-the-role-of-visas-trusted-agent-protocol-in-agentic-commerce) |
| 7 | Skyfire | Startup | Know Your Agent (KYA) identity plus payments over the open KYAPay protocol (OAuth 2.0, JWT, JWKS), USDC settlement | Agent builders and sellers | About $9.5M raised (secondary sources vary). Pricing not found | [Skyfire KYA docs](https://docs.skyfire.xyz/docs/kya), [Okta profile](https://www.okta.com/blog/company-and-culture/founders-in-focus-amir-sarhangi-ceo-of-skyfire/), [Business Wire](https://www.businesswire.com/news/home/20240821247203/en/Introducing-Skyfire-Payment-Rails-for-AI) |
| 8 | Keycard | Startup | Cryptographic agent verification, identity-bound tokens replacing static credentials, runtime access control | Developers and enterprises | $38M seed + Series A (a16z, boldstart, Acrew), Oct 2025. Pricing not found | [a16z](https://a16z.com/announcement/investing-in-keycard/), [FinTech Global](https://fintech.global/2025/10/23/keycard-secures-38m-to-advance-ai-agent-security/) |
| 9 | Aembit | Startup | Workload / non-human identity access for agents to enterprise services, including MCP | Enterprises | Shipping. Pricing not found | [Aembit vendor comparison](https://aembit.io/blog/10-identity-security-vendors-for-ai-agents-strengths-tradeoffs-and-how-they-fit/) (vendor's own blog, treat as marketing) |
| 10 | Astrix Security | Cisco-owned (formerly a startup) | Non-human and AI agent identity security | Enterprises | Cisco announced the acquisition 2026-05-04 and completed it 2026-06-29. Pricing not found | [Cisco blog](https://blogs.cisco.com/news/cisco-announces-intent-to-acquire-astrix-security) |
| 11 | Vouched | Identity verification | "Know Your Agent" verification, KYA-OS delegation standard, KnowThat.ai public agent registry | Businesses receiving agent traffic | Launched May 2025. Pricing not found | [Vouched KYA](https://www.vouched.id/know-your-agent), [Business Wire](https://www.businesswire.com/news/home/20250522624223/en/Vouched-Launches-Know-Your-Agent-Verification-to-Bring-Trust-and-Identity-to-the-Next-Generation-of-AI-Agents) |
| 12 | World / Tools for Humanity | Proof of personhood | AgentKit links agents to a unique iris-verified human, with x402; reveals a real person, not who | Sites and agent platforms | Launched Mar 2026 with Coinbase; partners include Vercel, Okta, Browserbase, Exa | [CoinDesk](https://www.coindesk.com/tech/2026/03/17/sam-altman-s-world-teams-up-with-coinbase-to-prove-there-is-a-real-person-behind-every-ai-transaction), [The Paypers](https://thepaypers.com/fraud-and-fincrime/news/tools-for-humanitys-agentkit-verifies-humans-in-ai-commerce) |
| 13 | Persona | Identity verification (KYC) | Human ID verification and deepfake defence; candidate KYC provider behind agent credentials | Businesses | $200M Series D at a $2B valuation (announced Apr 2025) | [Latham & Watkins, Persona's counsel](https://www.lw.com/en/news/latham-watkins-advises-persona-in-us200-million-series-d-funding-round) |
| 14 | Trulioo | Identity verification (KYC/KYB) | Individuals and businesses in 195+ countries, 450+ data sources | Businesses | Established. Pricing not found | [Trulioo](https://www.trulioo.com/) |

Not found in this scan: any consumer-facing product that shows an individual which AI agents and apps have access to their accounts and helps revoke them. The vendors above sell to enterprises, merchants or developers.

## 2. Standards and specifications

| Standard | Layer | What it gives MPT | Maturity and adoption (as found) | Source |
|---|---|---|---|---|
| OAuth 2.1 / OAuth 2.0 extensions (RAR, PAR, DPoP) | Authorization, delegation | Basis for reading and revoking app access (Phase 5); delegated scope (Phase 6) | Mature. NIST NCCoE proposes it for agent authorization | [NIST concept paper coverage](https://www.biometricupdate.com/202603/nist-concept-paper-explores-identity-and-authorization-controls-for-ai-agents) |
| MCP authorization | Agent-to-tool auth | Where connected AI tools get access; a source to audit | OAuth 2.1 support added for the HTTP transport (Jan 2026 per source) | [arXiv 2604.23280](https://arxiv.org/pdf/2604.23280), [dev.to NCCoE summary](https://dev.to/willamhou/nist-nccoe-ai-agent-identity-authorization-what-developers-need-to-build-1kp1) |
| A2A Agent Card (`/.well-known/agent.json`, optional JWS signature) | Agent-to-agent discovery | Machine-readable agent identity metadata to score | Published spec, signing optional | [dev.to NCCoE summary](https://dev.to/willamhou/nist-nccoe-ai-agent-identity-authorization-what-developers-need-to-build-1kp1) |
| W3C Verifiable Credentials (and DIDs) | Portable signed claims | Format for the Passport credential; selective disclosure fits the privacy brand | VCDM 2.0, Data Integrity 1.0 and Bitstring Status List 1.0 are Recommendations (May 2025); VC-JOSE-COSE's current Recommendation is dated 2026-10-13. Working Drafts: VCDM 2.1 (2026-10-22), Data Integrity 1.1 (2026-11-23), Bitstring Status List 1.1 (2026-11-11), Render Method (2026-10-13), Confidence Method (2026-10-22), Recognized Entities (2026-11-28). DID 1.1 is a Candidate Recommendation (2026-03-05). VC WG chartered to 2028-03-31. Current AP2 mandates use SD-JWT | [VCDM 2.1](https://www.w3.org/TR/vc-data-model-2.1/), [VC WG publications](https://www.w3.org/groups/wg/vc/publications/), [VC WG charter](https://www.w3.org/2026/03/vc-wg-charter.html), [DID 1.1](https://www.w3.org/TR/did-1.1/) |
| Google AP2 mandates | Payment authorization | Signed proof a human authorised a purchase; Layer B (principal) evidence | Announced Sep 2025, 60+ partners. v0.2.0 (2026-04-28) is still the latest release and adds Human Not Present payments; latest commit on main is 2026-04-29. Two mandate types (Checkout, Payment) as SD-JWTs. Donated to the FIDO Alliance 2026-04-28 with Mastercard's Verifiable Intent (draft v0.1, a separate specification). FIDO set up an Agentic Authentication working group and puts agent payments in its payments work; no FIDO draft found | [v0.2 specification](https://github.com/google-agentic-commerce/AP2/blob/main/docs/ap2/specification.md), [releases](https://github.com/google-agentic-commerce/AP2/releases), [Google](https://blog.google/products-and-platforms/platforms/google-pay/agent-payments-protocol-fido-alliance/), [FIDO Alliance](https://fidoalliance.org/fido-alliance-to-develop-standards-for-trusted-ai-agent-interactions/), [Verifiable Intent](https://verifiableintent.dev/) |
| HTTP Message Signatures (RFC 9421) / Web Bot Auth | Agent request authentication | Key-directory model for proving an agent's key; local verification (tier 1) | Underpins Visa TAP and Mastercard Agent Pay. The IETF webbotauth working group has one adopted draft, `draft-ietf-webbotauth-httpsig-protocol-01` (2026-10-29, intended Standards Track), covering the protocol, `Signature-Agent` header and key directory. It replaces, through an interim draft, the earlier architecture and directory drafts. No RFC yet; the April and August 2026 milestones are past and not marked done. Cloudflare's documentation still cites the older drafts (directory -03, architecture -02), so check which version a verifier accepts | [Adopted draft](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/), [IETF WG](https://datatracker.ietf.org/wg/webbotauth/about/), [IETF 127 minutes](https://datatracker.ietf.org/doc/minutes-127-webbotauth/), [Cloudflare docs](https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/) |
| Visa TAP and Mastercard Agentic Tokens | Payment-network agent identity | Where verified agents will be recognised by merchants | Live or rolling out (see table above) | [Visa](https://developer.visa.com/capabilities/trusted-agent-protocol/trusted-agent-protocol-specifications), [Mastercard](https://www.mastercard.com/us/en/news-and-trends/stories/2025/agentic-commerce-momentum.html) |
| SPIFFE / SPIFFE ID (SVID) | Workload identity | Operator-side identity for agents; key rotation | Operationally mature | [SecureW2 on IETF AIMS](https://securew2.com/blog/ietf-aims) |
| IETF WIMSE and AIMS draft (draft-ietf-wimse-aims) | Workload and agent identity | Token exchange across trust domains; likely direction for enterprise interop | The WIMSE working group has adopted AIMS: `draft-ietf-wimse-aims-01` (2026-11-02) replaces `draft-klrc-aiagent-auth`. Still an Internet-Draft | [Datatracker](https://datatracker.ietf.org/doc/draft-ietf-wimse-aims/) |
| NIST NCCoE agent identity and authorization | Guidance | Reference model: identification, authorization, delegation, logging | Concept paper (Feb 2026), not a standard | [Biometric Update](https://www.biometricupdate.com/202603/nist-concept-paper-explores-identity-and-authorization-controls-for-ai-agents), [ExecutiveGov](https://www.executivegov.com/articles/nist-nccoe-concept-paper-ai-agent-access-controls) |
| KYAPay / KYA (Skyfire), KYA-OS (Vouched) | Vendor-led KYA | Prior art for "know your agent" claims | Vendor-driven, not standards-body | [Skyfire](https://docs.skyfire.xyz/docs/kya), [Vouched](https://www.vouched.id/know-your-agent) |
| World ID / AgentKit with x402 | Proof of personhood | Optional "unique human" signal | Launched Mar 2026 | [CoinDesk](https://www.coindesk.com/tech/2026/03/17/sam-altman-s-world-teams-up-with-coinbase-to-prove-there-is-a-real-person-behind-every-ai-transaction) |

Two items were unsourced in the first scan and were checked under MPC-6972 (search summaries only; primary pages could not be fetched):

| Item | Result | Source |
|---|---|---|
| W3C Bitstring Status List (credential revocation) | **Verified.** Bitstring Status List v1.0 is one of seven W3C Recommendations in the Verifiable Credentials 2.0 family (announced May 2025). Suitable as the Phase 6/7 revocation-list format. | [W3C news](https://www.w3.org/news/2025/the-verifiable-credentials-2-0-family-of-specifications-is-now-a-w3c-recommendation/) |
| Certificate-Transparency-style logs (RFC 9162) | **Verified, with a correction.** RFC 9162 (CT v2.0, Dec 2021) exists but is **Experimental**, not Standards Track; it obsoletes RFC 6962. Use it as a design model for tamper-evident logs, not as a standard to claim conformance to. | [RFC Editor](https://www.rfc-editor.org/rfc/rfc9162.html), [Datatracker](https://datatracker.ietf.org/doc/rfc9162/) |

Still open: "log anchoring design to be confirmed" in section 4 (Phase 7) is a design decision, not a fact to source. On 2026-11-29 the RFC Editor still listed RFC 9162 as Experimental.

**Effects of the 2026-11-29 re-scan on later sections (recommendations not changed here):**
- Phase 6: AP2 v0.2 specifies SD-JWT for mandates (its authorization document uses SD-JWT VCs and says other formats could fill the same role). Do not assume a W3C Verifiable Credential is AP2-compatible; confirm the format before building.
- Phases 6-7: build any Web Bot Auth key directory behind the adapter layer; the draft is still changing.
- Phase 7: the IETF 127 minutes say reputation for individual users or sub-agent sessions is outside the working group's current charter, so do not expect this standard to supply it.

## 3. Gaps a privacy-first player could take

1. **Consumer side of agent access.** Every profiled vendor sells to enterprises, merchants or developers. No consumer "see what my agents can reach, then revoke" product turned up. This is Phase 5 and matches MPT's See / Learn / Delete loop.
2. **Minimum-disclosure principal proof.** Vouched, Skyfire and Persona attach real-world identity to agents; World proves "a unique human" without saying who. A credential that proves "a verified, low-risk person stands behind this agent" without revealing who is not clearly served (W3C VC selective disclosure supports it). Inference from the sources, not a sourced claim.
3. **Human baseline as root of trust.** No profiled player ties an agent credential to a measured exposure or risk baseline of the human. This is unique to MPT's Phases 3–4 and feeds Phase 6.
4. **Neutral aggregation.** Payment networks, Okta, Microsoft and startups each define their own registry. A neutral trust-score layer over several of them is open.

## 4. Recommendation per phase

| Phase | Recommendation | Reasoning | Standards to use | Partners to evaluate |
|---|---|---|---|---|
| 5 — Agent Footprint | **Build** the product; **adopt** OAuth and provider permission APIs for the data | The data comes from users' own Google, Microsoft, Slack and GitHub permission pages (strategy 2D). No consumer competitor found. Keep it a small experiment until Phase 2 KPIs are met, per the guardrail | OAuth 2.x; MCP authorization and A2A Agent Cards as things to detect | None required. Later: Aembit or Astrix are enterprise NHI tools, so treat as reference points, not partners |
| 6 — Agent Passport | **Adopt** standards, **partner** for KYC, do not build a KYC stack or a new credential format | Inventing a format contradicts the task goal. Card networks and Google already converge on signed credentials and key directories | W3C Verifiable Credentials; AP2 mandates for payment intent; Web Bot Auth key directory (RFC 9421) so credentials are recognised by Visa TAP and Mastercard | KYC: Persona, Vouched or Trulioo. Optional personhood signal: World ID. Decide by pricing and privacy terms (none found yet) |
| 7 — Agent Trust Network | **Partner** and interoperate; build only the issuer, trust-score and revocation feed | Registries are being built by Visa, Mastercard, Cloudflare, Microsoft, Okta and Skyfire. A competing network is a poor bet. MPT's own strategy already says issuer and reputation authority, not hot path | SPIFFE / WIMSE and OAuth for enterprise interop; W3C VC with a revocation list; log anchoring design to be confirmed *(unsourced)* | Cloudflare, Visa, Mastercard (recognition by merchants); Skyfire and Keycard (integration or acquirer candidates). Watch IETF AIMS |

## 5. Open items

- Pricing was found only for Microsoft; every other row needs a vendor call or pricing-page check.
- Check `docs/agent-identity-landscape.md` section 8 change log at each quarterly re-scan and confirm the items flagged "secondary source" there against primary pages once egress allows.
- Verify the Skyfire funding total against a primary source (only secondary reports of about $9.5M-$10M found on 2026-11-29). Astrix ownership and the Persona Series D were resolved on 2026-11-29 (section 1).
- Confirm the Visa and Mastercard 2026 updates on their own pages (both refused automated fetches on 2026-11-29).
- The **Pending Live Verification** items in section 6 (Microsoft Graph, GitHub, Slack) were not tested in the 2026-11-29 re-scan; they need calls on test accounts.
- Liability framing ("attestation, not guarantee") is a legal question this scan does not answer.
- The Notion output page and the Strategy section 3 link are done.

## 6. Phase 5 technical details (MPC-6971)

Full write-up: `docs/phase5-oauth-permission-apis.md`. Google PoC: `workers/oauth-poc/`.

- **Stack:** Cloudflare Worker, OAuth 2.0 authorization code + PKCE (S256), non-sensitive scopes (`openid email profile`), online access, HMAC-signed state cookie, no stored tokens, MPT's own token revoked before responding.
- **Refinement of the Phase 5 recommendation:** OAuth authenticates the user and lets MPT revoke tokens it holds. Listing and revoking *other* apps' grants depends on the provider: no consumer API at Google (MPC-6960); Workspace `tokens.list` needs verification and CASA; Microsoft Graph `oauth2PermissionGrants` is the likeliest member-level list-and-revoke API **Pending Live Verification**; GitHub and Slack are likely guided-audit only **Pending Live Verification**.
- **Status:** PoC unit-tested with mocked provider calls; live run pending test-account credentials.
- **Risks:** provider APIs may not expose grants; MPT holding OAuth access is a trust risk (mitigated by no storage and revoke-on-finish); focus risk against the Phase 2 KPI.

## 7. Phase deep-dives (proposals for decision)

Sections 1–5 are sourced research. This section is a proposal built on that research and on the Notion strategy page (sections 2A–2D). Figures, timings and scores are design assumptions, not sourced facts. Written 2026-09-30.

### Phase 5 — Agent Footprint: build, adopting OAuth and provider permission APIs

**Objectives**
- Show a user which AI apps and agents can reach their Google, Microsoft, Slack and GitHub accounts, what they can do, and let them revoke.
- Add an "Your AI Agents" hexagon with a per-agent exposure score.
- Feed the scan funnel (lead magnet: MPC-6961).

**Tech stack (proposed)**
- Google, Microsoft, Slack and GitHub OAuth with read-only scopes to list third-party app grants; user-initiated revoke through each provider's own revoke endpoint.
- Detection of MCP servers and A2A Agent Cards where a user connects them.
- Existing MPT scoring engine and 46-hexagon model; new tables: agents linked to user, grants, dated snapshots (fits MPC-6811).
- Feasibility spike first: MPC-6960 (Google).

**Outcomes**
- "These N AI tools can read your email" report; one-click revoke; before/after score.
- Agent inventory linked to the user's Clean Baseline.

**Benefits**
- Uses standards already in place; no new format to invent.
- Consumer gap: no consumer see-and-revoke product found (section 3).
- Bridges today's product to Phases 6–7 and builds the data model early.

**Risks and mitigations**
- Provider APIs may not expose every grant, and scopes may need app review. Mitigation: spike one provider first.
- MPT holding OAuth access is itself a trust risk. Mitigation: read-only scopes, no token storage beyond the session, clear consent copy; fix the open secret-rotation item first.
- Focus risk against the Phase 2 KPI (10K scans, 1K paid, $120K ARR by 2027-08-01). Mitigation: experiments only until the KPI is on track.

### Phase 6 — Agent Passport: adopt standards, partner for KYC

**Value**
- Recurring revenue per verified identity and per credential issued, rather than per transaction.
- Differentiator: proves "a verified, low-risk person stands behind this agent" with minimum disclosure, rooted in the Phase 4 Clean Baseline.
- Recognition by payment networks if credentials map to Web Bot Auth key directories (Visa TAP, Mastercard Agent Pay).

**ROI (how to model it; no numbers yet)**
- Cost side: KYC per-check fees (pricing not yet found), credential issuance and key management, legal and compliance.
- Revenue side: per-credential or per-agent subscription add-on to the Phase 4 subscription.
- Build-versus-partner saving: not building KYC or a credential format avoids the two largest engineering and compliance costs.
- Decision input needed: KYC vendor pricing before any ROI figure is quoted.

**Risks**
- Liability if MPT vouches for an agent that commits fraud. Mitigation: "attestation, not guarantee" wording, legal review.
- Standards churn (W3C VC governance and revocation still open; IETF AIMS is a draft). Mitigation: thin adapter layer.
- KYC vendor lock-in and privacy terms. Mitigation: two vendors behind one interface.
- Depends on Phases 3–4 shipping; no clean human baseline means no root of trust.

### Phase 7 — Agent Trust Network: partner and interoperate; build only issuer, trust score and revocation feed

**Explanation.** Visa, Mastercard, Cloudflare, Microsoft, Okta and Skyfire already run or define registries. MPT does not compete on the transaction path. It acts as issuer and reputation authority, like a certificate authority plus a credit bureau.

**Strategy**
1. Interoperate first: publish credentials others can verify locally (W3C VC, Web Bot Auth key directory, OAuth/SPIFFE for enterprise).
2. Run three services only: credential issuance, revocation feed, trust-score API.
3. Integrate with existing registries rather than replace them (Cloudflare, Visa, Mastercard, Skyfire, Keycard as candidates).

**Decision**
- Build: issuer, trust score, revocation feed. Partner: merchant recognition, KYC, payments. Do not build: a competing network, a new standard, a hot-path verifier.
- Revisit at Phase 6 exit, once real integration demand is measured.

**Objectives**
- Answer "can I trust this agent and who stands behind it" in milliseconds through cached feeds, without MPT in the hot path.
- Keep private, tamper-evident logs with periodic public hash anchoring (log design still to confirm).

**Trust score mechanism (proposed)**
- Inputs by layer: A identity (key bound, builder credential); B principal and liability (verified human or company, signed delegation, Clean Baseline score); C compute and incentives (declared, attested where possible); D track record (co-signed receipts, incident history).
- Output: a signed score credential plus reason codes and an expiry, so the checker verifies locally and only asks MPT on revocation or dispute.
- Score changes only through logged events; every change is explainable; subjects can appeal.
- Incentives (layer C) are declared and monitored, not proven; the score must say so.
- Weights and thresholds are set after Phase 5 data exists; none are fixed here.

**Change management**
- Versioned scoring model with a public changelog and a notice period before weights change.
- Staged rollout: shadow scoring, then advisory, then relied upon.
- Appeals and correction process for agent owners; revocation runbook with response-time targets.
- Quarterly standards watch (IETF AIMS/WIMSE, NIST NCCoE, Visa/Mastercard specs); adapter layer so a standards change does not force a rebuild.
- Governance: legal framing and a named owner for scoring decisions before Phase 7 launch.

## 8. Quarterly re-scan (MPC-6972)

**Cadence:** every quarter (1 Jan, Apr, Jul, Oct), driven by `.github/workflows/quarterly-standards-rescan.yml`, which opens a tracking issue with this checklist.

**Standards to re-scan each time**
1. W3C Verifiable Credentials: VCDM version, Bitstring Status List, Data Integrity, new Working Drafts (w3.org/TR, VC WG charter).
2. Google AP2: release tags and spec changes (github.com/google-agentic-commerce/AP2), FIDO Alliance status.
3. Web Bot Auth: IETF `webbotauth` WG drafts and RFC status, Cloudflare/Visa/Mastercard announcements.

**Each re-scan:** record what changed in the log below, update sections 1–2, list any claim still unsourced, and prefer primary pages over search summaries.

### Change log

| Date | Ticket | Changes |
|---|---|---|
| 2026-09-30 | MPC-6972 | Verified both unsourced items (Bitstring Status List is a W3C Recommendation; RFC 9162 is Experimental). VC: VCDM v2.1 in Working Draft, new specs (Render Method, Confidence) in progress. AP2: v0.2 released Apr 2026, donated to FIDO Alliance. Web Bot Auth: now an IETF WG with Internet-Drafts (directory -05, architecture -05). Limit: w3.org, IETF and ap2-protocol.org were unreachable, so these rest on search summaries. |
| 2026-11-29 | GitHub #30 (the 1 Oct cycle) | VC: Working Drafts for VCDM 2.1, Data Integrity 1.1, Bitstring Status List 1.1 and others; VC-JOSE-COSE Recommendation dated 13 Oct 2026. AP2: no release since v0.2.0; corrected the mandate description (Checkout and Payment, SD-JWT) and that Verifiable Intent is a separate specification; FIDO donation confirmed on primary pages. Web Bot Auth: the cited drafts are replaced by `draft-ietf-webbotauth-httpsig-protocol-01`; no RFC. AIMS adopted by WIMSE. Visa and Mastercard: Oct 2026 pilot and early access (search summaries only). Astrix and Persona claims resolved; Skyfire total, Phase 5 live checks and Phase 7 log anchoring remain open. |
