# MPC-11661 — HK hero test: do the 54 live checks return anything for an HK-only persona?

Date: 2026-11-29. Site tested: production, https://www.myprivacytool.io (registry on main at a0353327: 54 hexagons). Analysis only; no product code, copy or pricing changed.

## Verdict: NO HOOK

**0 of 10 runs produced an identity or breach finding.** Not one run returned a name, an address, a phone number, an email or username, or a breach. Every finding the scan produced was a fact about the visitor's own browser, device, language or network: 26 found, 4 checked and clear, 24 not checked, identical in all 10 runs.

This is not bad luck. The 54-hexagon registry (`shared/hexagon-registry/registry.js`) has **no identity hexagon and no breach hexagon at all** (categories: device, network, privacy, language, profile, orientation, fingerprint, storage, social, security, behavior). A visitor who just presses "Scan me" cannot get an identity or breach finding, from Hong Kong or anywhere else. The home-page scan also has no input field (0 text inputs on the page), and the product's own copy says: "We do not search broker sites for you yet."

The closest thing to an alarming result is two tiles marked "Needs fixing": Canvas Fingerprint and WebGL Signature. They are facts about the browser, which is exactly the class this test asked about, and not what the free-scan hook promises ("see what's out there about you").

## What this test does NOT show (read before using the verdict)

1. **No run used a Hong Kong egress.** See "Egress". All 10 runs came from a US cloud IP. Only locale, timezone, viewport and device were varied. HK egress would change the Location and Internet Provider tiles (and make `/api/hk-geo` answer HK, which switches on the Stop Spam card by itself); it would not add any hexagon type, so I do not expect it to change the 0 of 10, but I did not measure it.
2. **The typed-input doors were not exercised.** Identity-like results can only come from something the visitor types or pastes: an email on `/scan` (the page that has email inputs), or a pasted listing URL. I was told not to submit personal data. A synthetic address would be clear by construction, so it could not measure a hit rate either. **The question "does a real HK person who types their real email get a breach result" is unmeasured**, and it is the one that matters most now.
3. The scan ran in headless Chromium. Some of the 24 "not checked" tiles are probably an artefact of that and of the egress ("Check didn't finish": 9, "Can't check from here": 7, including all five social-account checks). A real signed-in HK browser might resolve a few of them. The ratio does not depend on them, because none is an identity or breach check.

## Method

- Target: live production site, not a local build. Entry: the home page `/`, the path a visitor lands on.
- 10 runs, each in a **fresh browser context** (no shared cookies or storage), Playwright with the pre-installed Chromium. Profiles varied locale (zh-HK, en-HK, one en-US control), timezone (Asia/Hong_Kong; America/Los_Angeles for the control), viewport and device (4 desktop, 5 phone/tablet emulations, one with a macOS user-agent). Phone and tablet profiles are emulations inside Chromium, not real devices. Two runs (R07, R08) also pressed "I have a Hong Kong number".
- Visitor path in every run: wait for load, choose **"Essential only"** on the cookie banner, press "See everything we found" on the full-screen device reveal, press **"Scan me"** (which is the consent click), wait 75 seconds, read all 54 tiles from the page. On phones I did not press "Tap to connect your phone's sensors", so no sensor permission was requested.
- Nothing was typed anywhere. No account, no email, no name, no phone number, no URL. No personal data of anyone was submitted.
- **Write guard.** Every non-GET request was aborted and logged, with one exception: the public scan's own `POST /api/consent` to the scan-report Worker, because without it the site refuses to scan ("We could not record your agreement just now, so nothing was scanned"). That call carries a random scan UUID, the consent-wording version, a hash of the wording and the locale; no personal data (`src/lib/scanConsent.ts`). I let **12 consent POSTs** through in total (one per successful "Scan me" press, across one probe and the 10 runs; the phone profiles and R07 had to be re-run after my script clicked the wrong button), so production holds up to 12 consent records from this test, each tied only to a random UUID. I did not check them in the database. The site's own copy says unsaved scan records are deleted 7 days after the report is delivered; these have no report. Other writes the page tried were Google Analytics 4 pings (7 per run), all blocked and not sent.
- Verdict mapping: **found** = the tile showed a value as "Needs fixing", "Seen · minor" or "Our guess"; **checked and clear** = "Clear"; **not checked** = "Not checked yet", "Check didn't finish" or "Can't check from here". If you count "Our guess" tiles as inferences rather than findings, the ratio is unchanged.
- Classes (registry category): **identity** and **breach** have no hexagons; **social** = Google, Meta, Microsoft, Social Platforms, Cross-Site Identity; **network** = Location, Internet Provider, Connection Type, WebRTC Leak, DNS Leak; **device/browser** = device, fingerprint, orientation, storage, language, profile, privacy; **other** = site-security checks and on-page behaviour tiles.

## Egress

- Environment: an Anthropic cloud container. The site's own `/whoami` returned Columbus, Ohio, United States (organisation "Anthropic, PBC"); `/api/hk-geo` returned `{"country":"US"}`; Cloudflare served the page from its IAD (Ashburn, Virginia) edge. One run's Location tile read Leesburg, Virginia.
- **HK-egress runs: 0 of 10. US-egress runs: 10 of 10.** The brief asked for at least 5 with a Hong Kong egress; this environment cannot provide one, and I did not use any proxy or VPN to pretend otherwise. R01–R09 are "Hong Kong locale and timezone on a US egress", not Hong Kong runs. R10 is a US locale control.
- On the four phone-profile runs the tile DOM omits the value line, so the Location and ISP values were not captured for those runs; the egress was the same container.

## The 10 runs

| Run | Locale | Timezone | Viewport / device | HK override | Egress (as the site saw it) | Hexagons produced | found | clear | not checked | Identity found | Breach found |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R01 | zh-HK | Asia/Hong_Kong | 1366×768 desktop Linux Chrome | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R02 | en-HK | Asia/Hong_Kong | 1920×1080 desktop Linux Chrome | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R03 | zh-HK | Asia/Hong_Kong | iPhone 13 emulation (390×844 @3x) | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R04 | en-HK | Asia/Hong_Kong | Pixel 7 emulation | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R05 | zh-HK | Asia/Hong_Kong | iPad (gen 7) emulation | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R06 | en-HK | Asia/Hong_Kong | 1440×900, macOS Chrome user-agent | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R07 | zh-HK | Asia/Hong_Kong | 1280×720 desktop | "I have a Hong Kong number" clicked | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R08 | en-HK | Asia/Hong_Kong | iPhone SE emulation | "I have a Hong Kong number" clicked | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R09 | zh-HK | Asia/Hong_Kong | Galaxy S9+ emulation | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |
| R10 | en-US | America/Los_Angeles | 1536×864 desktop (control, not HK) | — | US (not HK) | 54 of 54 | 26 | 4 | 24 | 0 | 0 |

Each run produced all 54 hexagons (0 missing). Every one of the 10 runs has the same per-hexagon verdicts: verified programmatically, no disagreement on any hexagon.

**Ratio: 0 of 10 runs produced at least one identity or breach finding (0%).**

## By class (identical in every run)

| Class | Hexagons in class | found | checked and clear | not checked | Same in all 10 runs |
|---|---|---|---|---|---|
| identity | 0 | 0 | 0 | 0 | yes |
| breach | 0 | 0 | 0 | 0 | yes |
| social | 5 | 0 | 0 | 5 | yes |
| device/browser | 33 | 22 | 2 | 9 | yes |
| network | 5 | 3 | 0 | 2 | yes |
| other | 11 | 1 | 2 | 8 | yes |

## Every hexagon, every run (no blanks)

| # | Hexagon (registry id) | Class | Verdict (all 10 runs) | What the UI said | Value shown (R01/R02, desktop) |
|---|---|---|---|---|---|
| 1 | WebRTC Leak (`webrtc-leak`) | network | not checked | Check didn't finish |  |
| 2 | Canvas Fingerprint (`canvas-fingerprint`) | device/browser | found | Needs fixing | Dune Pine |
| 3 | WebGL Signature (`webgl-fingerprint`) | device/browser | found | Needs fixing | Your graphics |
| 4 | Audio Signature (`audio-fingerprint`) | device/browser | not checked | Not checked yet |  |
| 5 | Installed Fonts (`font-detection`) | device/browser | found | Seen · minor | 9 fonts |
| 6 | Battery Status (`battery-fingerprint`) | device/browser | found | Seen · minor | 100% Charging |
| 7 | Display Profile (`screen-fingerprint`) | device/browser | found | Seen · minor | 1366x768 @1x |
| 8 | CPU Cores (`hardware-profile`) | device/browser | found | Seen · minor | 4 cores / 16GB |
| 9 | Connected Devices (`media-devices`) | device/browser | not checked | Check didn't finish |  |
| 10 | Fingerprint Protection (`fingerprint-protection`) | device/browser | not checked | Check didn't finish |  |
| 11 | Extensions (`extension-detection`) | device/browser | not checked | Check didn't finish |  |
| 12 | Timezone/Locale (`timezone-locale`) | device/browser | found | Seen · minor | Hong_Kong (zh-HK) |
| 13 | DNS Leak (`dns-leak`) | network | not checked | Can't check from here |  |
| 14 | Mixed Content (`mixed-content`) | other | checked and clear | Clear | Nothing found |
| 15 | Encryption (`tls-config`) | other | not checked | Check didn't finish |  |
| 16 | Security Headers (`security-headers`) | other | not checked | Can't check from here |  |
| 17 | Browser Status (`browser-security`) | other | not checked | Check didn't finish |  |
| 18 | Connection Security (`https-status`) | other | checked and clear | Clear | Nothing found |
| 19 | Keystroke Dynamics (`typing-patterns`) | other | not checked | Not checked yet |  |
| 20 | Mouse Tracking (`mouse-tracking`) | other | not checked | Not checked yet |  |
| 21 | Click Patterns (`click-patterns`) | other | not checked | Not checked yet |  |
| 22 | Engagement Map (`engagement-map`) | other | not checked | Not checked yet |  |
| 23 | Session Duration (`session-duration`) | other | found | Seen · minor | 1s |
| 24 | Scroll Behavior (`scroll-behavior`) | other | not checked | Not checked yet |  |
| 25 | Locale Mismatch (`language-mismatch`) | device/browser | not checked | Not checked yet |  |
| 26 | Language Fallbacks (`language-fallbacks`) | device/browser | not checked | Not checked yet |  |
| 27 | Primary Language (`primary-language`) | device/browser | found | Seen · minor | Chinese |
| 28 | Location (`location`) | network | found | Our guess · maybe | (US location / provider of the egress) |
| 29 | Device Status (`battery`) | device/browser | found | Seen · minor | Charging 100% |
| 30 | Internet Provider (`isp`) | network | found | Our guess · maybe | (US location / provider of the egress) |
| 31 | Estimated Profile (`demographic`) | device/browser | found | Our guess · weak | Adult (25-55) |
| 32 | User Profile (`user-profile`) | device/browser | found | Our guess · maybe | Local |
| 33 | Connection Type (`connection`) | network | found | Our guess · likely | Fast (4G/5G) |
| 34 | How You Found Us (`referrer`) | device/browser | found | Seen · minor | Direct or hidden |
| 35 | Privacy Settings (`privacy`) | device/browser | not checked | Check didn't finish |  |
| 36 | Screen Resolution (`screen`) | device/browser | found | Seen · minor | 1366×768 |
| 37 | Device Type (`device`) | device/browser | found | Seen · minor | Desktop (Linux) |
| 38 | Time Pattern (`time`) | device/browser | found | Seen · minor | Sun 03:48 PM |
| 39 | Browser (`browser`) | device/browser | found | Seen · minor | Chrome 158 |
| 40 | Social Platforms (`social-platforms`) | social | not checked | Can't check from here |  |
| 41 | Meta Services (`meta-services`) | social | not checked | Can't check from here |  |
| 42 | Google Account (`google-services`) | social | not checked | Can't check from here |  |
| 43 | Microsoft Account (`microsoft-services`) | social | not checked | Can't check from here |  |
| 44 | Cross-Site Identity (`cross-site-identity`) | social | not checked | Can't check from here |  |
| 45 | Cookies (`cookies-status`) | device/browser | checked and clear | Clear | Nothing found |
| 46 | IndexedDB (`indexeddb-status`) | device/browser | not checked | Check didn't finish |  |
| 47 | Local Storage (`localstorage-status`) | device/browser | checked and clear | Clear | Nothing found |
| 48 | Session Storage (`sessionstorage-status`) | device/browser | found | Seen · minor | 1 items (0.1 KB) |
| 49 | Cache & SW (`cache-status`) | device/browser | not checked | Check didn't finish |  |
| 50 | Rotation (`rotation-angle`) | device/browser | found | Seen · minor | 0° |
| 51 | Tilt Left/Right (`tilt-gamma`) | device/browser | found | Seen · minor | 0° |
| 52 | Tilt Forward/Back (`tilt-beta`) | device/browser | found | Seen · minor | 0° |
| 53 | Motion Sensors (`motion-sensors`) | device/browser | found | Seen · minor | Active |
| 54 | Orientation (`orientation`) | device/browser | found | Seen · minor | Landscape |

## Observations on the HK path

- Locale and device did not change any verdict: zh-HK, en-HK, en-US, desktop, phone and tablet all gave the same 26 / 4 / 24.
- The HK-specific content is the "Stop Spam" card (register a Hong Kong number on the Do-not-call registers). On an HK egress it appears by itself; here, R07 and R08 pressed the override. It is an action for the visitor, not a finding, and it asks for no data on the home page.
- Incidental, not part of the question, worth a look by whoever owns the consent copy: in the zh-HK probe the consent paragraph and the "who saw what" panel came out in Simplified Chinese while the Stop Spam card was Traditional. And after choosing "Essential only", the "who saw what" panel still listed Google Analytics 4 as "Ran"; the pings I saw carried consent-mode "denied" flags and were blocked by my guard, so I cannot say what a normal visitor's browser sent. I have not verified either of these beyond what the page showed.

## Which result would falsify the free-scan strategy

The strategy is "the free scan shows a visitor what is out there about them, so they act". Two results would falsify it:

1. **Already observed, for the no-input scan:** a visitor who only presses "Scan me" sees device facts, and 0 of 10 profiles saw anything identity- or breach-like. If the hook is meant to be the home-page scan, it is falsified now, regardless of country.
2. **Still to run, for the typed-input path:** the strategy survives only if the path where a visitor types their own email returns a real breach or listing finding for Hong Kong people often enough. As a proposed threshold (I did not declare one before running; the task did not give one, and this one is mine, for Chris to change): ask 10 consenting HK volunteers to type their own email into `/scan` themselves; **fewer than 3 of 10 getting at least one breach or listing finding falsifies it, 5 or more supports it**, in between is partial. I did not run this and would not do it for anyone without their say-so.

## Recommendation

Do not lead the report or the ad with "see what's out there". For an HK-only visitor the free scan can honestly lead with what their own browser tells every website (location, provider, device, fingerprint, language), and with the Stop Spam action for Hong Kong numbers. Anything identity-shaped has to come from the email door, so the next step is the 10-volunteer email test above, before the F4 pilot cases are chosen (MPC-11675).

## Differences from the Notion row's input spec

The row (created 2026-11-28) asks for three synthetic HK personas with phone, address, Chinese name and an HKID-shaped number, a results file at `docs/hk-hero-test-2026-12/results.md`, and hit rates by tier (US brokers / local platforms / fingerprint). This task's brief asked for 10 browser-profile runs and this file instead, and I followed the brief. Tier mapping from what was measured: US people-search brokers: no check exists in the free scan (it checks only pages the visitor pastes); local platforms (LIHKG, Carousell, OpenRice, JobsDB): no hexagon exists; browser-fingerprint checks (registry category "fingerprint", 12 tiles): 7 found, 0 clear, 5 not checked (WebRTC Leak, Audio Signature, Extensions, Fingerprint Protection, Connected Devices), the same in every run. No persona data of any kind was created or used.

## Appendix: the runner

One Playwright script, run once per profile with the profile as JSON (`node run1.cjs <out> '<profile json>'`). It is kept here for repeatability and is not part of the product.

```js
const { chromium, devices } = require('playwright');
const fs = require('fs');
const [,, outName, profileJson] = process.argv;
const P = JSON.parse(profileJson);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...(P.device ? devices[P.device] : {}), ...(P.ctx || {}) });
  const blocked = [], reqs = [];
  await ctx.route('**/*', (route) => {
    const r = route.request();
    if (['GET','HEAD','OPTIONS'].includes(r.method()) || /challenges\.cloudflare\.com|cdn-cgi\/rum|mpt-scan-report\.myprivacytool\.workers\.dev\/api\/consent$/.test(r.url())) return route.fallback();
    blocked.push(r.method() + ' ' + r.url().slice(0,140)); return route.abort();
  });
  const page = await ctx.newPage();
  page.on('request', (r) => { const u = r.url(); if (!/\.(png|svg|woff2?|css|js|webp|jpg|ico)(\?|$)|fonts\./.test(u) && !u.includes('/assets/')) reqs.push(r.method() + ' ' + u.slice(0,150)); });
  const log = (...a) => console.log('[' + P.id + ']', ...a);
  await page.goto(P.url || 'https://www.myprivacytool.io/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const bn = await page.locator('button').allInnerTexts();
  const cookieBtn = bn.find(t => /essential only|僅限必要|仅限必要|只限必要|只接受必要|reject/i.test(t) && !/accept analytics|接受分析/i.test(t));
  log('buttons-at-load', JSON.stringify(bn.filter(t=>t.length<40)));
  if (cookieBtn) { await page.getByRole('button',{name:cookieBtn.trim()}).first().click({timeout:4000}).then(()=>log('cookie choice clicked:',cookieBtn.trim())).catch(()=>log('cookie click failed')); } else log('no essential-only button found');
  const reveal = page.getByTestId('device-reveal-screen');
  if (await reveal.count()) { await reveal.getByRole('button',{name:/see everything we found/i}).click({timeout:5000}).catch(e=>log('reveal btn err')); await page.waitForTimeout(1500); }
  if (P.hkOverride) { await page.getByRole('button',{name:/hong kong number|香港號碼|香港号码|香港電話/i}).first().click({timeout:4000}).then(()=>log('clicked HK override')).catch(()=>log('no HK override button')); }

  const scan = page.getByTestId('scan-me');
  const sc = await scan.count();
  log('scan-me buttons', sc);
  if (sc) await scan.click({timeout:8000}).catch(e=>log('scan click err', e.message.split('\n')[0]));
  await page.waitForTimeout(P.wait || 75000);
  // reveal any collapsed hexagons
  for (const id of ['show-more','show-skipped']) { const t = page.getByTestId(id); if (await t.count()) { await t.first().click({timeout:3000}).then(()=>log('clicked',id)).catch(()=>{}); await page.waitForTimeout(1500); } }
  const items = await page.locator('button').evaluateAll(els => els.map(e => e.innerText).filter(t => t.split('\\n').filter(Boolean).length >= 3 && /\\n/.test(t) && /(: [^:\\n]+\\.|Tap to confirm\\.)\\s*$/.test(t)));
  const out = {
    profile: P, finalUrl: page.url(), nItems: items.length,
    items: items.map(t => t.split('\n').map(s=>s.trim()).filter(Boolean)),
    counts: await page.getByTestId('scan-counts-line').allInnerTexts().catch(()=>[]),
    risk: await page.getByTestId('risk-profile').allInnerTexts().catch(()=>[]),
    inputs: await page.locator('input,textarea').evaluateAll(els => els.map(e => ({type:e.type,name:e.name||e.id,ph:e.placeholder,aria:e.getAttribute('aria-label')}))),
    buttons: await page.locator('button').allInnerTexts(),
    hasDialog: await page.locator('[role=dialog]').count(),
    bodyText: await page.locator('body').innerText(),
    reqs: [...new Set(reqs)], blocked,
  };
  fs.writeFileSync(outName + '.json', JSON.stringify(out, null, 1));
  await page.screenshot({ path: outName + '.png', fullPage: true });
  log('items', items.length, 'blocked', blocked.length);
  await b.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
```
