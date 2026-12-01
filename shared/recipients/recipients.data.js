// GENERATED from shared/recipients/recipients.json by scripts/sync-recipients.mjs --emit-module. DO NOT EDIT: edit the JSON, then run `npm run recipients:module`.
export default {
  "schema_version": 1,
  "recipients": [
    {
      "key": "whoami",
      "name": "Visitor location lookup (/whoami)",
      "hosts": [
        "api.myprivacytool.io"
      ],
      "host_kind": "fixed",
      "surface": "edge",
      "data_items": [
        "ip",
        "country",
        "city",
        "device_profile"
      ],
      "purpose": "Shows you your own IP address and location; stores nothing.",
      "party": "first",
      "retention": {
        "days": 0,
        "text": "Nothing stored"
      },
      "consent_basis": "service",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "hk-geo",
      "name": "Hong Kong visitor detection (/api/hk-geo)",
      "hosts": [
        "www.myprivacytool.io"
      ],
      "host_kind": "fixed",
      "surface": "edge",
      "data_items": [
        "ip",
        "country"
      ],
      "purpose": "Detects Hong Kong visitors from the IP at our own edge; only the country code is returned.",
      "party": "first",
      "retention": {
        "days": 0,
        "text": "Nothing stored"
      },
      "consent_basis": "service",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "visit-log",
      "name": "Marketing visit log",
      "hosts": [
        "*.supabase.co"
      ],
      "host_kind": "pattern",
      "surface": "edge",
      "data_items": [
        "ip",
        "referrer",
        "utm",
        "country",
        "device_profile"
      ],
      "purpose": "Traffic attribution only, kept apart from your scan and account and never joined to them.",
      "party": "first",
      "retention": {
        "days": 7,
        "text": "Raw IP per country policy (default 7 days); country, source and device 730 days"
      },
      "consent_basis": "legitimate_interest",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9889: person and unknown visits only (functions/_visit-log.ts). IP shaped by the country policy (raw / truncated / none) before it leaves the Worker; referrer host + path; utm tags; country; device class. No user agent, headers or request path: bots and AI go to machine-mirror. Same host also serves the policy read (mpt_visit_log_policy), which sends nothing."
    },
    {
      "key": "machine-mirror",
      "name": "Bot and AI visit record",
      "hosts": [
        "*.supabase.co"
      ],
      "host_kind": "pattern",
      "surface": "edge",
      "data_items": [
        "user_agent",
        "ip",
        "page_load",
        "country",
        "city"
      ],
      "purpose": "Records which bots and AI crawlers visit, to classify automated traffic.",
      "party": "first",
      "retention": {
        "days": 7,
        "text": "Raw IP 7 days; user agent and network kept for bot forensics"
      },
      "consent_basis": "legitimate_interest",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9889: bot and AI visits only (edge_visits). The row carries request.cf (country, city, network) and the header set for bot forensics; the raw IP window is cut by the retention tasks (MPC-9891)."
    },
    {
      "key": "scan-report",
      "name": "Scan and report service",
      "hosts": [
        "mpt-scan-report.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "ip",
        "utm",
        "referrer",
        "scan_result"
      ],
      "purpose": "Runs your scan and delivers your report.",
      "party": "first",
      "retention": {
        "days": 7,
        "text": "Free: deleted 7 days after report delivery; paid: per plan"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "account-service",
      "name": "Account sign-in and your saved scans",
      "hosts": [
        "mpt-scan-report.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Emails you a sign-in link and keeps the scans you choose to keep in your account.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Kept until you delete your account, which removes the account and every scan in it; a saved scan result is deleted 12 months after the scan"
      },
      "consent_basis": "user_action",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9817. You type your own address into the sign-in form and press the button; the sign-in email itself goes out through the resend entry and the login through the supabase entry."
    },
    {
      "key": "business-team-service",
      "name": "Business team invitations and employee-authorised checks",
      "hosts": [
        "mpt-scan-report.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "name",
        "phone",
        "city",
        "country"
      ],
      "purpose": "An admin invites employees by email; each employee chooses to authorise their own check, and the admin sees counts for the authorised people only.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Invitation expires after 30 days; results are deleted when the employee withdraws, the admin removes them, or the team is deleted. The name, city and phone typed for a check are used once and never stored."
      },
      "consent_basis": "user_action",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-15",
      "until": null,
      "note": "MPC-9824 (F6). The invitation email goes out through the resend entry, the database through supabase; the broker/listing check reads only pages the employee pastes (user-pasted-listing). Nothing about an employee is read until that employee presses Authorise."
    },
    {
      "key": "leads",
      "name": "Lead and newsletter capture",
      "hosts": [
        "api.myprivacytool.io"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "name",
        "phone",
        "country",
        "city",
        "user_agent",
        "utm"
      ],
      "purpose": "Stores your sign-up or contact request.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Per relationship"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "learning-events",
      "name": "Learning-loop counters",
      "hosts": [
        "myprivacytool-webhook-receiver.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "page_load"
      ],
      "purpose": "Counts which hexagons fire so we can improve the scan; no person key.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Counters only"
      },
      "consent_basis": "analytics_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "channel-bot",
      "name": "Channel bot (Telegram and others)",
      "hosts": [
        "myprivacytool-webhook-receiver.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "message_text",
        "username"
      ],
      "purpose": "Runs the chat bot and replies to your messages.",
      "party": "first",
      "retention": {
        "days": 90,
        "text": "Telegram history until you ask; state 24 hours; interaction log 90 days"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "github-channel",
      "name": "GitHub connect channel (channels.myprivacytool.io)",
      "hosts": [
        "channels.myprivacytool.io"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "username"
      ],
      "purpose": "Shows the GitHub profile you chose to connect, and disconnects it on request.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Until you disconnect; a stored token not used for 90 days is deleted automatically"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Registered by MPC-9886: the site already called this host from src/lib/githubChannel.ts and it was missing from the registry. Same account as the rest of the platform; no third-party host added."
    },
    {
      "key": "oauth-session",
      "name": "Sign-in session (OAuth Worker)",
      "hosts": [
        "myprivacytool-oauth-poc.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "email"
      ],
      "purpose": "Tells the site whether you are signed in (a Google sign-in you started), and signs you out.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Until you sign out"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Registered by MPC-9886: the site already called this host from src/lib/oauthSession.ts and it was missing from the registry. Only called when this browser holds the sign-in hint. No third-party host added."
    },
    {
      "key": "deep-dive-api",
      "name": "Deep-dive and ownership-check API (webhook-receiver Worker)",
      "hosts": [
        "myprivacytool-webhook-receiver.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "email",
        "scan_result"
      ],
      "purpose": "Saves the answers you give about a finding and checks you own the address you want to look into.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Per the deep-dive and ownership-check retention rules"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": "VITE_DEEP_DIVE_API_URL",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Registered by MPC-9886: src/lib/hexagonInteractionApi.ts and src/lib/possessionApi.ts call whatever VITE_DEEP_DIVE_API_URL names (unset = nothing is sent). The flag is that variable, so the entry is live only where the site build sets it. If the variable names any other host the wrapper refuses the call, by design: add that host here first."
    },
    {
      "key": "cloudflare-turnstile",
      "name": "Cloudflare Turnstile",
      "hosts": [
        "challenges.cloudflare.com"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "ip",
        "user_agent"
      ],
      "purpose": "Bot check on the scan and on forms.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "legitimate_interest",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "exception": "Turnstile exception (design 8.2): loaded at the Scan me click; forms keep it on their own submit click"
    },
    {
      "key": "cloudflare-edge",
      "name": "Cloudflare (serving and rate limits)",
      "hosts": [
        "myprivacytool.io",
        "www.myprivacytool.io",
        "api.myprivacytool.io"
      ],
      "host_kind": "fixed",
      "surface": "edge",
      "data_items": [
        "ip",
        "page_load"
      ],
      "purpose": "Serves the site and limits abuse.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "exception": "Cloudflare serves the page and enforces rate limits; first-party processing on load is allowed (rule 2)"
    },
    {
      "key": "cloudflare-web-analytics",
      "name": "Cloudflare Web Analytics",
      "hosts": [
        "static.cloudflareinsights.com"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "page_load"
      ],
      "purpose": "Cookieless page statistics.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "analytics_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "ga4",
      "name": "Google Analytics 4",
      "hosts": [
        "www.googletagmanager.com",
        "www.google-analytics.com",
        "*.google-analytics.com"
      ],
      "host_kind": "pattern",
      "surface": "browser",
      "data_items": [
        "device_profile",
        "utm"
      ],
      "purpose": "Site analytics (device type, browser, city, country, ISP, campaign tags).",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "analytics_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "google-stun",
      "name": "Google STUN servers",
      "hosts": [
        "stun.l.google.com",
        "stun1.l.google.com"
      ],
      "host_kind": "stun",
      "surface": "browser",
      "data_items": [
        "ip"
      ],
      "purpose": "Lets the WebRTC leak hexagon see your public IP; runs only inside the consented scan.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Moved inside the scan by MPC-9888; before consent the browser uses iceServers: []."
    },
    {
      "key": "google-fonts",
      "name": "Google Fonts",
      "hosts": [
        "fonts.googleapis.com",
        "fonts.gstatic.com"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "ip",
        "user_agent"
      ],
      "purpose": "Web fonts on /footprint and /hexagon-taxonomy. Ended 2026-11-08: both pages now serve their fonts from our own origin.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": "2026-11-08",
      "note": "Ended by MPC-9886: Inter, Fira Code, Bricolage Grotesque, IBM Plex Sans/Mono are self-hosted (latin subsets, SIL OFL 1.1). The registry crawl fails if either host is requested after the until date.",
      "exception": "Ended 2026-11-08 (MPC-9886); kept so the history renders. No call site remains."
    },
    {
      "key": "supabase",
      "name": "Supabase",
      "hosts": [
        "*.supabase.co"
      ],
      "host_kind": "pattern",
      "surface": "db",
      "data_items": [
        "city",
        "country",
        "email",
        "email_domain",
        "email_hash",
        "ip",
        "message_text",
        "name",
        "phone",
        "referrer",
        "scan_result",
        "username",
        "utm"
      ],
      "purpose": "Database that holds saved scans and sign-ups.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: webhook-receiver state-store.js keeps chat conversation state (24 h) whose keys and bodies carry phone, email, name and the platform user id (username); added phone, name, username. MPC-9885: mpt-leads saveBaseline sends SHA-256(email) as email_hash plus the scan scores; added email_hash. MPC-9885: partner-api monitors store the monitored value (email, phone, handle or a domain); added email_domain. MPC-9885: mpt-cairn-blackboard stores the investigation seed email and username and fact values (email, username; phone only if HASH_FACT_TYPES leaves it unhashed); username and phone were already listed (MPC-9885 other tasks). MPC-9885: social-listeners stores Telegram/X updates, probe captures and event-log rows (sender key, @username, name, message text; a shared contact adds a phone); added message_text. MPC-9885: shared/support rest-store.ts keeps support cases (message text and the sender's email, phone or handle); added message_text. MPC-9885: scan-report writes users/leads rows with the visitor IP and utm/referrer, and the listing inputs (name, phone, city, country); added utm, referrer, city, country. MPC-9886: utm added because /HongKongSpam inserts its row (utm_source/medium/campaign, optional email) straight into Supabase from the browser."
    },
    {
      "key": "supabase-signups",
      "name": "Supabase (sign-up forms)",
      "hosts": [
        "*.supabase.co"
      ],
      "host_kind": "pattern",
      "surface": "browser",
      "data_items": [
        "email",
        "utm"
      ],
      "purpose": "Stores the email you type into the newsletter or Hong Kong spam sign-up form, when you submit it.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-25",
      "until": null,
      "note": "MPC-10790: the browser writes the /newsletter and Hong Kong spam sign-ups straight to Supabase, each its own form submit. They were carried under the scan_consent entry above, which the Workers' database use needs. Split so each use has its own basis; the same project and host, no new recipient."
    },
    {
      "key": "notion",
      "name": "Notion",
      "hosts": [
        "api.notion.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "name",
        "phone",
        "country",
        "ip",
        "city",
        "device_profile",
        "utm",
        "referrer",
        "username"
      ],
      "purpose": "Lead log.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: the mpt-leads lead row (workers/mpt-leads/worker.js) also carries city, browser/OS/device (device_profile), UTM tags and the referrer URL; added city, device_profile, utm, referrer. MPC-9885: the Cairn Notion mirror (mpt-cairn-blackboard/notion-sync.js) copies fact values as stored, so usernames reach Notion; added username."
    },
    {
      "key": "resend",
      "name": "Resend",
      "hosts": [
        "api.resend.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "ip",
        "name",
        "scan_result"
      ],
      "purpose": "Sends your report and follow-up email.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: the mpt-leads confirmation and alert emails greet the visitor by first name and the alert names the lead; added name. MPC-9885: scan-report report email carries the scan findings in the body and the IP values in its attached JSON file; added scan_result, ip."
    },
    {
      "key": "hubspot",
      "name": "HubSpot",
      "hosts": [
        "js-na2.hsforms.net",
        "api.hubapi.com",
        "api.hsforms.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "name",
        "phone",
        "scan_result",
        "username"
      ],
      "purpose": "CRM and newsletter.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: webhook-receiver hubspot-client.js also sends the channel handle and platform user id (twitter_handle, platform_user_id); added username."
    },
    {
      "key": "github-commit-search",
      "name": "GitHub commit search",
      "hosts": [
        "api.github.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Email hexagon: looks up your email in public commit metadata.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "hunter",
      "name": "Hunter.io",
      "hosts": [
        "api.hunter.io"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Looks your email up in a business-contact enrichment service; used only where an API key is set.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": "HUNTER_API_KEY",
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "hibp",
      "name": "Have I Been Pwned",
      "hosts": [
        "haveibeenpwned.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Breach check (key optional).",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": "HIBP_API_KEY",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Not live: no HIBP_API_KEY is set and the Privacy page says breach checks are not performed (MPC-9823). Stays off until MPC-9904 ships the paid-key check, the DPA entry and the copy."
    },
    {
      "key": "gravatar",
      "name": "Gravatar / Libravatar",
      "hosts": [
        "gravatar.com",
        "api.gravatar.com",
        "seccdn.libravatar.org"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email_hash"
      ],
      "purpose": "Email hexagon: checks for a public avatar using a hash of your email.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "rdap",
      "name": "RDAP",
      "hosts": [
        "rdap.org"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email_domain"
      ],
      "purpose": "Email hexagon: looks up the domain of your email.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "cloudflare-doh",
      "name": "Cloudflare DNS over HTTPS",
      "hosts": [
        "cloudflare-dns.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email_domain"
      ],
      "purpose": "Email hexagon: DNS records for the domain of your email.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "dashscope",
      "name": "AI model providers (any provider; currently Alibaba Cloud, Qwen models)",
      "hosts": [
        "dashscope-intl.aliyuncs.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "message_text"
      ],
      "purpose": "Language models used to work out what a message sent through a messaging channel is about, and to write replies to help requests made through the website HELP button, email or a messaging channel. They receive the message text and short approved help-article excerpts, with email addresses and phone numbers removed first. We may use other providers and models, open-source or closed-source, in any country, and this list is updated before a new one is used with customer personal data.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "telegram",
      "name": "Telegram Bot API",
      "hosts": [
        "api.telegram.org"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "message_text",
        "username"
      ],
      "purpose": "Delivers bot messages on Telegram.",
      "party": "platform",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null
    },
    {
      "key": "deep-scan-sites",
      "name": "Deep-scan username sites",
      "hosts": [
        "gitlab.com",
        "keybase.io",
        "hacker-news.firebaseio.com",
        "codeberg.org",
        "dev.to",
        "api.chess.com",
        "lichess.org",
        "hub.docker.com",
        "api.github.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "username"
      ],
      "purpose": "Opt-in username scan across public sites.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Sites other than api.github.com are contacted only after the separate DEEP YES opt-in."
    },
    {
      "key": "oauth-providers",
      "name": "OAuth providers (Google, GitHub, Reddit)",
      "hosts": [
        "accounts.google.com",
        "oauth2.googleapis.com",
        "openidconnect.googleapis.com",
        "www.googleapis.com",
        "github.com",
        "api.github.com",
        "www.reddit.com",
        "oauth.reddit.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "username"
      ],
      "purpose": "Connects the account you choose to connect; uses your own tokens.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: added api.github.com (workers/github-channel reads the connected account's own profile, repos, starred and events, and revokes the grant). The host is shared with github-commit-search and github-issues; each call declares its own key."
    },
    {
      "key": "slack",
      "name": "Slack",
      "hosts": [
        "slack.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "country",
        "device_profile",
        "utm",
        "referrer"
      ],
      "purpose": "Internal lead notification (no IP or email).",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: the mpt-leads lead notification quotes the referrer URL in its Other Info line; added referrer."
    },
    {
      "key": "user-pasted-listing",
      "name": "Page you paste for the listing check",
      "hosts": [],
      "host_kind": "user_supplied",
      "surface": "worker",
      "data_items": [
        "page_load"
      ],
      "purpose": "Reads the public broker page whose address you pasted, to see whether it lists you.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "disclosure": {
        "en": "The public page whose address you paste for the listing check gets an ordinary page request from our Worker, which it sees as coming from us, not from you. Why: to see whether the page lists you. Kept: provider-side."
      }
    },
    {
      "key": "stripe",
      "name": "Stripe",
      "hosts": [
        "api.stripe.com",
        "checkout.stripe.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "plan_name"
      ],
      "purpose": "Hands you to a Checkout session to pay for a plan; switched off until paid plans open, and nothing is sent while it is off.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": "CHECKOUT_ENABLED",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: the entry named a flag (STRIPE_ENABLED) that no code reads. functions/api/stripe-checkout.ts is gated by CHECKOUT_ENABLED, so the entry now says that and is enabled: with the switch off no call is made, exactly as before. The call sends the plan name only (price id and plan in the return URL); the customer's card and email are entered at checkout.stripe.com by the visitor. MPC-9894: Privacy/Cookies must say Stripe is used once checkout is switched on, and that it is currently off."
    },
    {
      "key": "pwned-passwords",
      "name": "Have I Been Pwned (password check)",
      "hosts": [
        "api.pwnedpasswords.com"
      ],
      "host_kind": "fixed",
      "surface": "browser",
      "data_items": [
        "password_hash_prefix",
        "ip",
        "user_agent"
      ],
      "purpose": "Optional password exposure check in the browser: only the first 5 characters of a SHA-1 hash leave the page (k-anonymity), never the password.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": true,
      "flag": "VITE_PASSWORD_CHECK",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9886: switched on in the registry because the Pages production build sets VITE_PASSWORD_CHECK=true (verified in the Cloudflare Pages project wwwmyprivacytool, 2026-11-08), i.e. the check is live. The flag still gates the feature."
    },
    {
      "key": "meta-graph",
      "name": "Meta Graph (Messenger, Instagram, WhatsApp)",
      "hosts": [
        "graph.facebook.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "message_text",
        "username",
        "phone"
      ],
      "purpose": "Delivers replies in Messenger and WhatsApp conversations: the consent card, the menu buttons and the short confirmations.",
      "party": "platform",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: switched ON because webhook-receiver sendWhatsApp already calls graph.facebook.com whenever META_WHATSAPP_KEY and WHATSAPP_PHONE_NUMBER_ID are set (it was seeded off as 'stubs'). Both senders self-gate on their own secrets, so no flag. phone added (WhatsApp `to`). MPC-9894: Privacy/Cookies must say WhatsApp is live. CK-9971: Messenger replies are live for people with a role on the Meta app (admin test); public use waits for Meta review. Purpose reworded from \"WhatsApp live, Messenger a stub\". CK-9971: dpa_listed set true on 2026-11-17 (Chris: yes, Meta on the DPA)."
    },
    {
      "key": "platform-replies",
      "name": "Other channel platforms (X, Discord, LINE, Viber, WeChat, Zalo, YouTube)",
      "hosts": [
        "api.x.com",
        "discord.com",
        "api.line.me",
        "chatapi.viber.com",
        "api.weixin.qq.com",
        "openapi.zalo.me",
        "www.googleapis.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "message_text",
        "username"
      ],
      "purpose": "Replies and lookups on the secondary chat/social channels (Discord, LINE, Viber, WeChat, Zalo); each channel runs only when its own switch is on and the sender is allow-listed.",
      "party": "platform",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "MPC-9885: switched ON because the channel handlers already call these hosts whenever their own switch is on (DISCORD_SCAN, LINE_EXTRAS, VIBER_EXTRAS, WECHAT_EXTRAS, ZALO_EXTRAS) plus an allow-list; the registry flag PLATFORM_REPLIES_ENABLED was read by no code. With every switch off nothing is called. MPC-9894 to confirm which channels are live before Privacy lists them."
    },
    {
      "key": "xposedornot",
      "name": "XposedOrNot (breach lookup)",
      "hosts": [
        "api.xposedornot.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Free community breach lookup, switched off: not used without a licence.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Decision B (Director, 2026-11-08): no XposedOrNot without a licence. src/lib/osintLookup.ts refuses this provider before any request is made.",
      "note": "Registered disabled by MPC-9886 so the host is known to CI and the wrapper; enabling it needs a licence decision."
    },
    {
      "key": "planned-licensed-people-data",
      "name": "Licensed people-data vendor",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "name",
        "phone",
        "email",
        "city"
      ],
      "purpose": "Planned: would receive name, place, phone, email.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Planned, disabled until added to registry and policy before switch-on (rule 7). MPC-9846 quotes due 2026-11-14; vendor must be named in Privacy, DPA and FAQ before switch-on (MPC-9828/9829).",
      "planned": true
    },
    {
      "key": "planned-touch-ledger-platforms",
      "name": "Touch-ledger platform APIs",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "ip",
        "email",
        "utm"
      ],
      "purpose": "Planned: would receive raw IP, session, email, YouTube channel, UTM.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Planned, disabled until added to registry and policy before switch-on (rule 7). Parked 2026-10-10; nothing built.",
      "planned": true
    },
    {
      "key": "planned-billing",
      "name": "Stripe / RevenueCat billing",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "plan_name",
        "email"
      ],
      "purpose": "Planned: would receive plan, billing email.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Planned, disabled until added to registry and policy before switch-on (rule 7). Paid plans not live (MPC-7647-A3).",
      "planned": true
    },
    {
      "key": "planned-mirror-risk-breach",
      "name": "Mirror-risk breach provider",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Planned: would receive email.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Planned, disabled until added to registry and policy before switch-on (rule 7). Workers not deployed.",
      "planned": true
    },
    {
      "key": "planned-claude-email-classifier",
      "name": "Claude as email classifier",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "message_text"
      ],
      "purpose": "Planned: would receive inbound email sender and text.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Planned, disabled until added to registry and policy before switch-on (rule 7). Not yet in the DPA (MPC-8528, MPC-8689, MPC-9225).",
      "planned": true
    },
    {
      "key": "planned-geolocation",
      "name": "Geolocation provider",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "ip"
      ],
      "purpose": "Planned: would receive IP.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "reason": "Planned, disabled until added to registry and policy before switch-on (rule 7). Nothing planned; ipify and ipapi.co exist only as a false policy claim.",
      "planned": true
    },
    {
      "key": "anthropic",
      "name": "Anthropic API (content drafting)",
      "hosts": [
        "api.anthropic.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [],
      "purpose": "Drafts our own marketing posts from our own prompts in the content pipeline; no visitor data is sent.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "ANTHROPIC_API_KEY",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885: the content-consumer Worker already called this host. Sends prompts only."
    },
    {
      "key": "cloudflare-api",
      "name": "Cloudflare API (analytics reads)",
      "hosts": [
        "api.cloudflare.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [],
      "purpose": "Reads our own zone traffic totals for the metrics collector; sends no visitor data.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "CLOUDFLARE_ANALYTICS_TOKEN",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885. Read-only GraphQL; the request carries our API token and a date range. MPC-9885: flag corrected to CLOUDFLARE_ANALYTICS_TOKEN, the secret the collector reads (it skips the call when unset); CLOUDFLARE_API_TOKEN is not set on that Worker."
    },
    {
      "key": "ga4-data-api",
      "name": "Google Analytics Data API (reports)",
      "hosts": [
        "analyticsdata.googleapis.com",
        "oauth2.googleapis.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [],
      "purpose": "Reads our own GA4 report totals for the metrics collector; sends no visitor data.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "GA4_SERVICE_ACCOUNT_JSON",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885: collector reads aggregate reports with our service-account token. The tag that sends visitor data to GA4 is the separate `ga4` entry. MPC-9885: flag corrected to GA4_SERVICE_ACCOUNT_JSON, the secret the collector requires (GA4_PROPERTY_ID is a constant in code, not an env var)."
    },
    {
      "key": "google-ads-api",
      "name": "Google Ads API (account reads)",
      "hosts": [
        "googleads.googleapis.com",
        "oauth2.googleapis.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [],
      "purpose": "Reads our own Google Ads account configuration (conversion actions, later aggregate campaign stats) for the metrics collector; read-only, sends no visitor data.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "GOOGLE_ADS_REFRESH_TOKEN",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-09",
      "until": null,
      "note": "Added by MPC-9915. OAuth refresh-token exchange plus GoogleAdsService searchStream only; never a mutate call. Offline conversion upload (Stage C, gclid + timestamp) is a separate decision and would need its own data_items and consent gate (MPC-9882)."
    },
    {
      "key": "youtube-data-api",
      "name": "YouTube Data API (channel stats)",
      "hosts": [
        "www.googleapis.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "username"
      ],
      "purpose": "Reads our own YouTube channel statistics for the metrics collector (no visitor data), and, when that extra is switched on, the public channel of an allow-listed commenter (their channel id).",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "YOUTUBE_API_KEY",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885. MPC-9885: username added for workers/social-listeners/src/youtube-extras.ts (channels.list with the commenter's channel id). MPC-9894: Privacy must mention it."
    },
    {
      "key": "meta-ads-insights",
      "name": "Meta Marketing API (ad insights)",
      "hosts": [
        "graph.facebook.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [],
      "purpose": "Reads our own ad account totals for the metrics collector; read-only, sends no visitor data.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "META_ADS_KEY",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885. Separate from `meta-graph` (Messenger/Instagram/WhatsApp, still stubs and switched off)."
    },
    {
      "key": "firestore",
      "name": "Google Firestore (conversation state)",
      "hosts": [
        "firestore.googleapis.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "name",
        "phone",
        "message_text",
        "username"
      ],
      "purpose": "Stores per-conversation state for the chat channels so a reply can continue where it stopped.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side (document ids carry the channel user id, phone or email)"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": "FIRESTORE_SA_TOKEN",
      "country_overrides": {},
      "dpa_listed": true,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885: webhook-receiver firestore-client.js. Not in the Map's 29; MPC-9894 decides the DPA and Privacy wording. Also added name (the state holds the channel display name)."
    },
    {
      "key": "x-api",
      "name": "X (Twitter) API",
      "hosts": [
        "api.x.com",
        "upload.twitter.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "username",
        "message_text"
      ],
      "purpose": "Reads and posts on our own X account (mirror replies, media upload, channel probes).",
      "party": "platform",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885. `platform-replies` (the reply channels, flag-gated and off) keeps api.x.com too; this entry is the live account-level use. MPC-9885: flag is null, not X_BEARER_TOKEN: the DM, token-refresh and media-upload calls use the OAuth user token / consumer keys and ran without a bearer token, so a bearer flag would newly refuse them (the bearer-only lookups already skip themselves when it is unset)."
    },
    {
      "key": "make-webhooks",
      "name": "Make.com webhooks (content hand-off)",
      "hosts": [
        "*.make.com"
      ],
      "host_kind": "pattern",
      "surface": "worker",
      "data_items": [],
      "purpose": "Hands approved marketing posts to our Make scenario for publishing; carries post text only, no visitor data.",
      "party": "processor",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "MAKE_WEBHOOK_URL",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885: host is built from the MAKE_WEBHOOK_URL secret (hook.eu1.make.com today); the wrapper checks it at runtime."
    },
    {
      "key": "github-issues",
      "name": "GitHub Issues (support intake)",
      "hosts": [
        "api.github.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email",
        "message_text"
      ],
      "purpose": "Opens an issue in our private repository when a support case needs engineering.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": "SUPPORT_GITHUB_TOKEN",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885: shared/support/github-issue-intake.ts. Shares the host with `github-commit-search`; different purpose and data."
    },
    {
      "key": "github-extras",
      "name": "GitHub public profile (extras check)",
      "hosts": [
        "api.github.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "username"
      ],
      "purpose": "Reads the public profile and public events of an allow-listed GitHub account that opened an issue, comment or pull request on our repository (no credential sent).",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": true,
      "flag": "GITHUB_EXTRAS",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885: workers/social-listeners/src/github-extras.ts. Shares the host with `github-commit-search`; the handler is off unless GITHUB_EXTRAS=on. MPC-9894: Privacy must mention it."
    },
    {
      "key": "internal-workers",
      "name": "Our own Workers (service-to-service)",
      "hosts": [
        "*.myprivacytool.workers.dev"
      ],
      "host_kind": "pattern",
      "surface": "worker",
      "data_items": [
        "email",
        "phone",
        "username"
      ],
      "purpose": "One of our Workers calling another of our Workers (cairn bridge, core brain, scan report); stays inside our own Cloudflare account.",
      "party": "first",
      "retention": {
        "days": null,
        "text": "Not stored by the call itself"
      },
      "consent_basis": "service",
      "phase": "pre_click",
      "enabled": true,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "note": "Added by MPC-9885. First party, so no outside recipient; registered so a workers.dev host is checked rather than exempt. MPC-9885: cairn-push.mjs and e2e.mjs send the seed email and fact values (email, raw phone, username) to the cairn bridge Worker, which hashes phones before storing; added email, phone, username."
    },
    {
      "key": "osint-whatsapp-profile",
      "name": "WhatsApp profile metadata provider (RapidAPI, paid tier)",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "phone"
      ],
      "purpose": "Deep dive: whether the WhatsApp number has a profile photo or is a business account.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side (vendor not yet named)"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "planned": true,
      "reason": "Off by decision (Director, MPC-9885): the WhatsApp deep-dive provider is a paid-tier vendor whose host is set by an env variable and is named nowhere in the repo. Stays off until the vendor and host are chosen, listed here with its hosts, and put in the DPA and Privacy copy (MPC-9894).",
      "note": "MPC-9885: webhook-receiver/deepDive.ts called an unregistered host built from env. Paid tier, scan_consent basis, sends the WhatsApp number (phone). While off, the deep-dive reports this provider as not checked."
    },
    {
      "key": "osint-spam-registry",
      "name": "Phone spam-registry provider (paid tier)",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "phone"
      ],
      "purpose": "Deep dive: how many spam flags a phone number has.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side (vendor not yet named)"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "planned": true,
      "reason": "Off by decision (Director, MPC-9885): the WhatsApp deep-dive provider is a paid-tier vendor whose host is set by an env variable and is named nowhere in the repo. Stays off until the vendor and host are chosen, listed here with its hosts, and put in the DPA and Privacy copy (MPC-9894).",
      "note": "MPC-9885: webhook-receiver/deepDive.ts called an unregistered host built from env. Paid tier, scan_consent basis, sends the WhatsApp number (phone). While off, the deep-dive reports this provider as not checked."
    },
    {
      "key": "osint-breach-db",
      "name": "Phone breach-database provider (paid tier)",
      "hosts": [],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "phone"
      ],
      "purpose": "Deep dive: how many breach records contain a phone number.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side (vendor not yet named)"
      },
      "consent_basis": "scan_consent",
      "phase": "post_click",
      "enabled": false,
      "flag": null,
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-08",
      "until": null,
      "planned": true,
      "reason": "Off by decision (Director, MPC-9885): the WhatsApp deep-dive provider is a paid-tier vendor whose host is set by an env variable and is named nowhere in the repo. Stays off until the vendor and host are chosen, listed here with its hosts, and put in the DPA and Privacy copy (MPC-9894).",
      "note": "MPC-9885: webhook-receiver/deepDive.ts called an unregistered host built from env. Paid tier, scan_consent basis, sends the WhatsApp number (phone). While off, the deep-dive reports this provider as not checked."
    },
    {
      "key": "ga4-measurement-protocol",
      "name": "Google Analytics Measurement Protocol (server events)",
      "hosts": [
        "www.google-analytics.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [],
      "purpose": "Sends three server-side flow events (a message arrived, the email link was confirmed, the report email was delivered) to our own GA4 property so the funnel can be measured. Each event carries only its name, the channel name for a message that arrived, and a random anonymous id. No email, handle, message text, IP or scan result.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "service",
      "phase": "post_click",
      "enabled": true,
      "flag": "GA4_SERVER_EVENTS_ENABLED",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-23",
      "until": null,
      "note": "MPC-11111: opened for the DebugView run, to be reverted straight after. Needs all three together: enabled true here, GA4_SERVER_EVENTS_ENABLED=true on core-brain, scan-report and social-listeners, and the GA4_API_SECRET secret."
    },
    {
      "key": "email-guess-service",
      "name": "Email guess (opens the sealed token from a bot's bridge link)",
      "hosts": [
        "mpt-scan-report.myprivacytool.workers.dev"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "email"
      ],
      "purpose": "Opens the sealed token in a bot's bridge link so /scan can ask \"Is this your main email?\" about an address you published in your own X bio. Our own Worker; stores nothing and logs nothing.",
      "party": "first",
      "retention": {
        "days": 0,
        "text": "Nothing is stored"
      },
      "consent_basis": "service",
      "phase": "pre_click",
      "enabled": true,
      "flag": "VITE_EMAIL_GUESS_ENABLED",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-26",
      "until": null,
      "note": "MPC-11111: opened for the DebugView run, to be reverted straight after. The magic guess needs all four together: this entry enabled true, EMAIL_GUESS_ENABLED on scan-report and social-listeners, the EMAIL_GUESS_KEY secret, and VITE_EMAIL_GUESS_ENABLED."
    },
    {
      "key": "serpapi-discovery",
      "name": "SerpAPI (finds your listing on a broker site with a web search)",
      "hosts": [
        "serpapi.com"
      ],
      "host_kind": "fixed",
      "surface": "worker",
      "data_items": [
        "name",
        "city"
      ],
      "purpose": "Only after you have signed a removal authorisation that covers finding your listing. We send one search per broker site, made of your full name and your city, for example: site:<broker> \"<name>\" \"<city>\". SerpAPI runs the search on Google and sends back the result links. We then open each linked page ourselves to check it is you, and discard it if it is not. Nothing else about you is sent.",
      "party": "third",
      "retention": {
        "days": 31,
        "text": "SerpAPI keeps search data for 31 days, then deletes it (its Legal Documents, section 10). Its no-storage mode is Enterprise-only and is not used."
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": false,
      "flag": "SERPAPI_DISCOVERY_ENABLED",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-11-30",
      "until": null,
      "note": "MPC-11670: approved by Chris 2026-11-30, switched OFF. Needs all of: enabled true here, SERPAPI_DISCOVERY_ENABLED=true on the worker, the SERPAPI_API_KEY secret (Free plan only, 250 searches a month, the code stops at 200), and a removal authorisation covering discovery for the case. A lawyer should read SerpAPI's terms (retention, Google scraping, result storage) before this is switched on for anyone who has not agreed."
    },
    {
      "key": "broker-listing-page",
      "name": "Broker page found by search (checks it is you)",
      "hosts": [],
      "host_kind": "user_supplied",
      "surface": "worker",
      "data_items": [
        "page_load"
      ],
      "purpose": "Only after you have signed a removal authorisation that covers finding your listing. When a search returns a link on a people-search site, our Worker opens that one public page to check whether it is about you, and discards it if it is not. The site sees an ordinary page request from us, not from you. Nothing about you is sent in the request.",
      "party": "third",
      "retention": {
        "days": null,
        "text": "Provider-side"
      },
      "consent_basis": "user_action",
      "phase": "post_click",
      "enabled": false,
      "flag": "BROKER_PAGE_FETCH_ENABLED",
      "country_overrides": {},
      "dpa_listed": false,
      "since": "2026-12-01",
      "until": null,
      "note": "MPC-11670: switched OFF. Registered at Chris's instruction 2026-12-01 so the page check can be wired. Needs enabled true here and BROKER_PAGE_FETCH_ENABLED on the removal Worker. Pairs with serpapi-discovery."
    }
  ]
};
