// MPC-7470 (D12): the saved-scan wording of record. Changing it needs Chris's written approval.
import { legalBlocks } from "@/lib/legalBlocks";
import { describe, it, expect, vi, afterEach } from "vitest";
import { screen } from "@testing-library/react";
import { renderPage } from "@/test/render";
import Privacy from "./Privacy";

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

describe("Privacy: saved scan", () => {
  it("2.4 says a scan is saved only with the email and the box, for 12 months, and what is counted without personal data", () => {
    renderPage(<Privacy />);
    expect(screen.getByRole("heading", { name: "2.4 Your Saved Scan Result" })).toBeInTheDocument();
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain(
      "The free scan runs in your browser and shows you the results there. We do not save the result unless you ask for your report. " +
        "When you enter your email address and tick the box to save your scan result, we save the full result, meaning the technical details your browser reported " +
        "such as IP address, device, browser, language, screen and fingerprint-style values, together with your email address, for 12 months, so your report can show it. " +
        "If you leave without giving an email address, we do not save the result (see section 2.0 for what pressing Scan me sends). We only count, without personal data, how many visitors finish a scan and how many ask for a report, " +
        "through our analytics if you accepted analytics cookies.",
    );
  });

  it("2.0 and the retention line match; the old save-everything wording and the 90-day rule are gone", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain("The finished result stays in your browser. It is not sent to us unless you ask for your report and choose to save it (see section 2.4).");
    expect(text).toContain("is kept for 12 months, then deleted automatically");
    expect(text).not.toMatch(/even if you never give us an email/i);
    expect(text).not.toMatch(/90 days after the scan/i);
    expect(text).not.toMatch(/accepted the consent banner, we also save/i);
  });

  // MPC-9894: the recipient sentences are generated from the registry (shared/recipients/recipients.json); these tests pin what each one must say.
  const sentence = (key: string) => legalBlocks().privacy.groups.flatMap((g) => g.items).find((i) => i.key === key)!.text;

  it("keeps the email-check disclosure (the domain only to the DNS and registration lookups; a scrambled fingerprint, not the address, to the avatar services)", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain(sentence("cloudflare-doh"));
    expect(sentence("cloudflare-doh")).toContain("the domain of your email address");
    expect(sentence("rdap")).toContain("the domain of your email address");
    expect(text).toContain(sentence("gravatar"));
    expect(sentence("gravatar")).toContain("a scrambled fingerprint of your email address");
    expect(sentence("gravatar")).not.toMatch(/receives your email address/);
  });

  // MPC-8452: the GitHub commit search sends the WHOLE address, and no breach check runs today. Both must stay stated plainly (wording check 2026-10-27).
  it("says the whole address goes to GitHub, and that no breach check runs", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain(sentence("github-commit-search"));
    expect(sentence("github-commit-search")).toMatch(/receives your email address/);
    expect(text).toContain("We do not currently check whether your email address appears in data breaches");
  });

  // MPC-9776: the optional password check sends 5 hash characters to Have I Been Pwned from the visitor's browser; that must be named here.
  it("names Have I Been Pwned for the password check and says what is sent", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    const s = sentence("pwned-passwords");
    expect(text).toContain(s);
    expect(s).toContain("Have I Been Pwned");
    expect(s).toContain("only the first 5 characters of a SHA-1 hash leave the page");
    expect(s).toContain("never the password");
    expect(s).toMatch(/your IP address/);
  });
});

// MPC-7494: the "Recognising your device" paragraph (docs/policy-wording-mpc-7491.md) goes live in the same flip as the feature (VITE_RECOGNITION_ENABLED).
describe("Privacy: recognising your device (MPC-7494)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("is not shown while recognition is off, and third-party information stays 2.5", () => {
    renderPage(<Privacy />);
    expect(screen.queryByRole("heading", { name: "2.5 Recognising Your Device" })).toBeNull();
    expect(screen.getByRole("heading", { name: "2.5 Information from Third Parties" })).toBeInTheDocument();
    expect(flat(document.body.textContent ?? "")).not.toContain("Recognising your device");
  });
  it("is shown as 2.5 when recognition is on, with the approved wording, and third-party information becomes 2.6", () => {
    vi.stubEnv("VITE_RECOGNITION_ENABLED", "true");
    renderPage(<Privacy />);
    expect(screen.getByRole("heading", { name: "2.5 Recognising Your Device" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2.6 Information from Third Parties" })).toBeInTheDocument();
    expect(flat(document.body.textContent ?? "")).toContain(
      "If you choose to, we can tell you when we recognise the device you are using from the technical details its browser shows us, without using a cookie. " +
        "We do this in the open: when it happens we show you that we recognised you, which details we used and how, and what you can do about it, including asking us to delete it. " +
        "We do not recognise your device in the background. If you do nothing, we do not link a visit to you. Recognising a device is only used with your consent, " +
        "and you can withdraw it at any time by contacting us or deleting your scan number record.",
    );
  });
});

// MPC-7538: the HK Stop Spam section, English and Traditional Chinese. Wording is a draft for Chris (MPC-7545) and a lawyer.
describe("Privacy: HK Stop Spam section", () => {
  it("has an English and a Chinese section the consent line can link to", () => {
    renderPage(<Privacy />);
    expect(document.getElementById("hk-stop-spam")).toHaveAttribute("lang", "en");
    expect(document.getElementById("hk-stop-spam-zh")).toHaveAttribute("lang", "zh-HK");
    expect(screen.getByRole("heading", { name: "15. HK Stop Spam (Hong Kong Do-not-call page)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "15. 香港拒收垃圾訊息頁面（HK Stop Spam）" })).toBeInTheDocument();
  });

  it("covers data held, no phone numbers, purpose, 90-day retention with the marketing exception, PDPO rights and not-OFCA", () => {
    renderPage(<Privacy />);
    const en = flat(document.getElementById("hk-stop-spam")?.textContent ?? "");
    expect(en).toContain("We never ask for, receive or store your phone number.");
    expect(en).toContain("one reminder email on the day your protection starts");
    expect(en).toContain("We send no marketing email to anyone who has not ticked it.");
    expect(en).toContain("We delete your email address and the whole record 90 days after your protection date.");
    expect(en).toContain("The exception is if you ticked");
    expect(en).toContain("Personal Data (Privacy) Ordinance (PDPO)");
    expect(en).toContain("privacy@myprivacytool.io");
    expect(en).toContain("We are not OFCA");
    const zh = flat(document.getElementById("hk-stop-spam-zh")?.textContent ?? "");
    expect(zh).toContain("我們從不索取、接收或儲存你的電話號碼");
    expect(zh).toContain("90 日");
    expect(zh).toContain("《個人資料（私隱）條例》");
    expect(zh).toContain("我們不是通訊辦");
    expect(document.querySelector('#hk-stop-spam a[href="https://www.dnc.gov.hk"]')).not.toBeNull();
  });
});

// MPC-7645: the referral section follows the site switch (wording is a draft for Chris and a lawyer).
describe("Privacy: referral programme section", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is not shown while the programme is off", () => {
    renderPage(<Privacy />);
    expect(screen.queryByRole("heading", { name: "16. Inviting Friends (Referral Programme)" })).not.toBeInTheDocument();
  });

  it("when on, says what is kept, that invited addresses are hashed, no reminders, unsubscribe, and the 10-person cap", () => {
    vi.stubEnv("VITE_REFERRALS_ENABLED", "true");
    renderPage(<Privacy />);
    expect(screen.getByRole("heading", { name: "16. Inviting Friends (Referral Programme)" })).toBeInTheDocument();
    const t = flat(document.getElementById("referrals")?.textContent ?? "");
    expect(t).toContain("On our servers we keep only a SHA-256 hash of the address, not the address itself");
    expect(t).toContain("send no reminders");
    expect(t).toContain("unsubscribe link");
    expect(t).toContain("up to 10 people in total");
    expect(t).toContain("privacy@myprivacytool.io");
  });
});

describe("Privacy: Telegram 19 or over rule and keep-until-asked (MPC-9014, draft wording)", () => {
  it("states the bot is 19 or over, that age is self-declared, that nothing is kept before Y, and that it is kept until you ask us to delete it", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain("Our Telegram bot is for people aged 19 or over");
    expect(text).toContain("We cannot check your age, so this relies on your answer.");
    expect(text).toContain("we start keeping these details only after you reply Y to confirm you are 19 or over");
    expect(text).toContain("We keep it until you ask us to delete it.");
    expect(text).not.toContain("The 90 days count from your last message.");
    expect(text).toContain("confirm you are 16 or older with a checkbox");
  });
});

describe("Privacy: Telegram bot (draft wording, unreviewed)", () => {
  it("says message text and public profile details are received, they are kept until you ask us to delete them, and gives the privacy address for deletion", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain("we receive what you send (including message text)");
    expect(text).toContain("the public details of your profile that Telegram makes available to bots");
    expect(text).toContain("We keep it until you ask us to delete it.");
    expect(text).not.toContain("then it is deleted automatically");
    expect(text).toContain("delete everything linked to your Telegram id at any time by writing to privacy@myprivacytool.io");
    expect(text).toContain("send STOP, or tap");
    expect(text).toContain("Delete my scan data");
    expect(text).toContain("wipe your footprints and keep your footsteps clean");
    expect(text).toContain("each hexagon is a footprint");
    expect(text).toContain("each scan is a footstep");
    expect(text).toContain("part of your shadow and not all of it");
    expect(text).toContain("we never change them for you");
    expect(text).not.toContain("{contact}");
  });
});

// MPC-7915: the section about answers to a hexagon appears only when the learning build flag is on, so the policy says it exactly when collection is enabled.
describe("Privacy: answers about a hexagon (2.4A)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is not shown while the learning flag is off", () => {
    vi.stubEnv("VITE_LEARNING_EVENTS", "");
    renderPage(<Privacy />);
    expect(screen.queryByRole("heading", { name: "2.4A Your Answers About a Hexagon" })).not.toBeInTheDocument();
  });

  it("when on, says what is and is not recorded, the consent condition, the 30-person rule, the 90 days and how to ask for deletion", () => {
    vi.stubEnv("VITE_LEARNING_EVENTS", "true");
    renderPage(<Privacy />);
    expect(screen.getByRole("heading", { name: "2.4A Your Answers About a Hexagon" })).toBeInTheDocument();
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain("If you accepted analytics in the cookie banner");
    expect(text).toContain("If you did not accept analytics, nothing is sent.");
    expect(text).toContain("We do not record what we found");
    expect(text).toContain("after at least 30 people have answered about it");
    expect(text).toContain("We keep each answer for about 90 days.");
    expect(text).toContain("To ask us to delete the answers linked to your random code, write to privacy@myprivacytool.io");
  });
});


// CK-9848: the retention period of the scans (report delivery) record is stated, and the sentence is pinned.
describe("Privacy: report delivery record retention (CK-9848)", () => {
  it("states 7 days after delivery unless you keep your scan (MPC-9894)", () => {
    renderPage(<Privacy />);
    const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("is kept 7 days after your report is delivered, then deleted, unless you keep your scan");
    expect(text).not.toMatch(/kept 30 days|after 30 days; the rest/);
  });
});

describe("Privacy: unused connection tokens (MPC-11258)", () => {
  it("6B Your controls says stored GitHub and Reddit tokens unused for 90 days are deleted automatically", () => {
    renderPage(<Privacy />);
    const text = flat(screen.getByTestId("connected-accounts").textContent ?? "");
    expect(text).toContain("Even if you do not disconnect, we automatically delete a stored GitHub or Reddit token that has not been used for 90 days.");
  });

  it("the GitHub and Reddit bullets do not say 'until you disconnect' without the 90-day delete", () => {
    renderPage(<Privacy />);
    const text = flat(screen.getByTestId("connected-accounts").textContent ?? "");
    expect(text).toContain("until you disconnect (we delete them automatically if the token is not used for 90 days)");
    expect(text).toContain("until you disconnect (not used after 90 days without connecting again, and deleted automatically if not used for 90 days)");
  });
});

describe("Privacy: security section (MPC-10805)", () => {
  it("claims only the incident checklist that exists, not a breach detection and response process", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain("Incident Response: We keep a short written checklist for investigating a problem and rolling back a bad release. We do not yet have a full incident response plan or run practice drills");
    expect(text).not.toContain("Procedures to detect and respond to breaches");
  });
});

// MPC-9224: wording for the Telegram email ask (Chris approved 2026-11-07, 24-month consent record). Legal read MPC-6798 of THIS text still needed.
describe("Privacy: email given in Telegram", () => {
  it("states what is kept, the 24-hour deletion, the consent record and what STOP does", () => {
    renderPage(<Privacy />);
    const text = flat(document.body.textContent ?? "");
    expect(text).toContain("Email Address Given in Telegram");
    expect(text).toContain("If you do not click the link in that email within 24 hours, we delete the address.");
    expect(text).toContain("Typing an address is not consent to marketing emails.");
    expect(text).toContain("which keeps only the scrambled code, not the address");
    expect(text).toContain("is kept for 24 months, or until you ask us to delete it");
  });

  it("does not promise to remove everything we hold", () => {
    renderPage(<Privacy />);
    expect(flat(document.body.textContent ?? "")).not.toMatch(/remove everything I hold/i);
  });
});
