import { useEffect } from "react";
import { PrivacyRecipients, VisitLogSentence } from "@/components/LegalRecipients";
import { renderConsent } from "../../shared/recipients/consent-text";
import { CONSENT_CONFIG } from "../../shared/recipients/consent-config";
import Seo from "@/components/Seo";
import { HK_POLICY_ANCHOR, HK_POLICY_EN, HK_POLICY_ZH, type HkPolicyCopy } from "@/data/hkSpamCopy";
import pageMeta from "@/data/pageMeta.json";
import { referralsEnabled } from "@/lib/referral";
import { recognitionFlagOn } from "@/lib/webScan";
import { learningEventsEnabled } from "@/lib/learning/events";

// MPC-7538: one language of the HK Stop Spam section. Wording lives in src/data/hkSpamCopy.ts (MPC-7542 reviews the Chinese).
const HkPolicyBlocks = ({ copy, id }: { copy: HkPolicyCopy; id: string }) => (
  <div id={id} lang={copy.lang} className="scroll-mt-24">
    <h2 className="mt-8 text-2xl font-bold text-foreground">{copy.title}</h2>
    <p className="text-muted-foreground">{copy.intro}</p>
    {copy.blocks.map((b) => (
      <div key={b.heading}>
        <h3 className="mt-4 text-xl font-semibold text-foreground">{b.heading}</h3>
        {b.paragraphs?.map((t) => (
          <p key={t} className="text-muted-foreground">
            {t}
          </p>
        ))}
        {b.bullets && (
          <ul className="list-inside list-disc space-y-2 text-muted-foreground">
            {b.bullets.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
      </div>
    ))}
    <p className="text-muted-foreground">
      <a href="https://www.dnc.gov.hk" target="_blank" rel="noopener noreferrer" className="text-brand underline hover:text-foreground">
        {copy.ofcaLinkText}
      </a>{" "}
      <a href="https://www.pcpd.org.hk" target="_blank" rel="noopener noreferrer" className="text-brand underline hover:text-foreground">
        {copy.pcpdLinkText}
      </a>
    </p>
  </div>
);

const CONSENT_DAYS = CONSENT_CONFIG.n_hours / 24;

const Privacy = () => {
  // The consent line on /HongKongSpam links to #hk-stop-spam (or #hk-stop-spam-zh); the section renders after load, so scroll to it here.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView?.();
  }, []);

  return (
    <>
      <Seo {...pageMeta["/privacy"]} path="/privacy" />
      <main className="min-h-screen bg-background">
        <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="prose prose-lg max-w-none">
            <h1 className="mb-2 text-4xl font-bold text-foreground">
              Privacy Policy
            </h1>
            <p className="mb-8 text-lg text-muted-foreground">
              Last updated: 1 December 2026
            </p>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                1. Introduction
              </h2>
              <p className="text-muted-foreground">
                MyPrivacyTOOL ("we," "us," "our," or "Company") is committed to
                protecting your privacy and ensuring you have a positive
                experience on our website and services. This Privacy Policy
                explains how we collect, use, disclose, and safeguard your
                information when you visit our website and use our services.
              </p>
              <p className="text-muted-foreground">
                Please read this Privacy Policy carefully. If you do not agree
                with our policies and practices, please do not use our services.
                If you have any questions, contact us at{" "}
                <a
                  href="mailto:privacy@myprivacytool.io"
                  className="text-brand underline hover:text-foreground"
                >
                  privacy@myprivacytool.io
                </a>
                .
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                2. Information We Collect
              </h2>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                2.0 What Stays in Your Browser
              </h3>
              <p className="text-muted-foreground">
                The free scan on our homepage reads device, browser and network
                characteristics in your browser and shows them to you there. Two
                parts of it use a server. Your IP address and approximate
                location come from a lookup on our own servers, which stores
                nothing. When you press Scan me, your browser sends us a record
                of your agreement (a random scan ID, the version of the wording
                and a hash of the text you saw), and the network leak check asks an
                outside service for the public address your connection shows (the
                services are named in section 5). The finished result stays in
                your browser. It is not sent to us unless you ask for your report
                and choose to save it (see section 2.4). If you give us details to
                look up, such as an email address, they go to our servers to run
                the lookups (see section 2.1). If you leave without giving us an
                email address, we keep no copy of your scan result, only the
                record that you pressed Scan me. The other information described
                below is stored only when you take an action that submits it (for
                example, entering your email address, messaging our bot, or
                requesting a scan of a social handle).
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                2.1 Information You Provide Directly
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Free Account:</strong> A free account is optional. If you
                  tick "Keep my scan and create my free account" (consent version
                  2026-11-08-v1) or sign in at /account, we hold your email
                  address, the scans you link to the account and the record of the
                  consent you gave. There is no password: you sign in with an
                  emailed link, and the sign-in session is kept in your browser's
                  local storage. You can delete the account and every linked scan
                  at any time with "Delete my account and all scans" on /account.
                  When paid plans open, we expect to ask for more details, such as
                  a name, and we will update this policy before we do
                </li>
                <li>
                  <strong>Scan Requests:</strong> Email addresses and data
                  exposure information you request us to search for
                </li>
                <li>
                  <strong>Payment Information:</strong> We take no payments and
                  hold no payment details today. When paid plans open, we expect
                  payments to be handled by a payment processor (named as planned
                  in section 5), and we will update this
                  policy before we collect any billing address or payment details
                </li>
                <li>
                  <strong>Communications:</strong> Feedback, support requests,
                  inquiries sent to our customer support team
                </li>
                <li>
                  <strong>Newsletter & Waitlist Sign-ups:</strong> Email address
                  and the page or campaign you signed up from, stored in our CRM
                  (the CRM provider is named in section 5)
                </li>
                <li>
                  <strong>Scan Summary Submitted with Your Email:</strong> If you
                  enter your email to receive or save your scan summary, we store
                  the email address together with your risk score and the number of
                  data points you confirmed
                </li>
                <li>
                  <strong>Messaging Channel Data:</strong> If you contact us through
                  a messaging channel (currently Telegram, Messenger, WhatsApp and the web start page),
                  we store your channel ID, display name, your replies, and your
                  conversation stage so we can continue the conversation. When you
                  message our Telegram bot we receive what you send (including
                  message text), your Telegram user id, and the public details of
                  your profile that Telegram makes available to bots, such as your
                  name, @handle, profile photo details, bio and, where public, a
                  linked personal channel. We do not receive your phone number or
                  contacts unless you share them. We use this to run your privacy
                  scan and to measure what a messaging channel makes visible about
                  a person. On Telegram we start keeping these details only
                  after you reply Y to confirm you are 19 or over; before that we
                  keep only the stage of the conversation. We keep it until you ask us to delete it. Our team can see it on a restricted basis; it is
                  not shared publicly. You can ask us to delete everything linked
                  to your Telegram id at any time by writing to{" "}
                  <a
                    href="mailto:privacy@myprivacytool.io"
                    className="text-brand underline hover:text-foreground"
                  >
                    privacy@myprivacytool.io
                  </a>
                  . You can also do it yourself in the chat: send STOP, or tap
                  &ldquo;Delete my scan data&rdquo; in the /fix list, and we delete
                  your saved scan results, your fix-list progress and re-check
                  records, any deeper scan results and your consent record, and we
                  stop checking your profile. In your results each hexagon is a
                  footprint: one piece of information about you that is visible,
                  counted out of 30. The footprints you leave across the web make
                  up your digital shadow, and each scan is a footstep, a dated
                  snapshot of where you stand at that moment. Our scan only sees
                  what Telegram shows to our bot, so it is part of your shadow and
                  not all of it. Our aim is that you wipe your
                  footprints and keep your footsteps clean: we help you find what
                  your Telegram profile shows to bots and guide you to remove it,
                  then we delete our copy. We delete only what we hold; the
                  Telegram settings stay yours to change and we never change them
                  for you, and anything Telegram itself stores is outside our
                  control.
                </li>
                <li>
                  <strong>Messenger and WhatsApp Chats:</strong> When you message
                  our Facebook Page on Messenger, or our WhatsApp number, we
                  receive what you send or tap (text and button taps), your
                  Messenger page-scoped id or your WhatsApp phone number, and the
                  time. Our first reply is a consent card. Until you tap &ldquo;I
                  agree&rdquo; we send you nothing more than the menu and save
                  nothing about you. If you tap &ldquo;Ask a question&rdquo; and
                  agree, we save the time you agreed, the version of this policy
                  you saw and that you asked to speak to us, and we tell our team
                  that someone has asked a question (the channel and a short code,
                  never your name, id or message). A person on our team then reads
                  your message in the Messenger or WhatsApp inbox, where Meta keeps
                  it under its own terms. In this chat we do not use an AI model to
                  read or answer your messages, and we do not add you to our CRM. We
                  keep what we save for at most 24 hours. You can delete it sooner
                  by tapping &ldquo;Delete my data&rdquo;, by sending STOP or DELETE,
                  or by writing to{" "}
                  <a
                    href="mailto:privacy@myprivacytool.io"
                    className="text-brand underline hover:text-foreground"
                  >
                    privacy@myprivacytool.io
                  </a>
                  . Tapping &ldquo;No thanks&rdquo; deletes what we saved and we do
                  not message you again until you start a new chat. Meta runs
                  Messenger and WhatsApp itself and is named in section 5; we
                  cannot delete what Meta holds in your own account.
                </li>
                <li>
                  <strong>Email Address Given in Telegram:</strong> If our
                  Telegram bot offers to email you your report and you reply with
                  your email address, we keep that address only to send you one
                  confirmation email. We do not store it in the record of your
                  Telegram messages, our analytics or our logs. If you do not
                  click the link in that email within 24 hours, we delete the
                  address. If you do click it, we send your report, the address
                  is kept like any other email address you give us (see section
                  6), and we keep a record of your consent: a scrambled code
                  (a SHA-256 hash) of the address, the channel (Telegram), when we
                  asked, when you confirmed, and which version of our wording you
                  saw. We link your Telegram id to that address so that sending
                  STOP can find and delete your Telegram details. Typing an
                  address is not consent to marketing emails. Sending STOP
                  deletes your Telegram details and adds your address to our
                  single list of addresses we never email, which keeps only the
                  scrambled code, not the address.
                </li>
                <li>
                  <strong>Optional Contact Details:</strong> Where you choose to
                  provide them, your first and last name and mobile number (for
                  example to receive scan results by SMS, WhatsApp or Telegram),
                  stored in our CRM together with a record of the consent you gave,
                  when, and which version of our wording you saw
                </li>
                <li>
                  <strong>Age Confirmation:</strong> On our website we ask you to
                  confirm you are 16 or older with a checkbox. Our Telegram bot is
                  for people aged 19 or over: it asks you to reply Y only if you
                  are, and it records nothing from your messages before you do. We
                  cannot check your age, so this relies on your answer. Our Messenger
                  and WhatsApp chats are for people aged 16 or over: please do not
                  use them if you are younger, and we do not ask for your date of
                  birth there. We do not collect or store your date of birth
                </li>
                <li>
                  <strong>Handles You Ask Us to Scan:</strong> Social media handles
                  and platform names you submit, and the number of data points and
                  confidence score found for them
                </li>
                <li>
                  <strong>Survey & Questionnaire Data:</strong> Information you
                  provide voluntarily to help improve our services
                </li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                2.2 Information Collected Automatically
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Device Information:</strong> Device type, operating
                  system, browser type, IP address. The scan shows you your own
                  IP address and approximate location using our own service,
                  which reads them from your connection and sends them back to
                  you without storing them. Who receives your IP address, and
                  when, is listed in section 5
                </li>
                <li>
                  <strong>Usage Analytics:</strong> Pages visited, time spent on
                  pages, clicks, referrer source (through the analytics services named in section 5, only after you allow analytics)
                </li>
                <li>
                  <strong>Cookies & Similar Technologies:</strong> Preference settings,
                  your cookie choice and, if you sign in or connect an outside
                  account, a session kept in your browser storage or in a cookie
                  (each one is named in the Cookie Policy)
                </li>
                <li>
                  <strong>Engagement Records:</strong> For users of our scan
                  workflow, whether you clicked through, confirmed an email or
                  mobile number, and completed a full scan
                </li>
                <li>
                  <strong>Location Information:</strong> General geolocation
                  derived from IP address (not precise location)
                </li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                2.3 Visit Log and Bot Record
              </h3>
              <p className="text-muted-foreground">
                <VisitLogSentence />{" "}
                The log is filed by the country your connection arrives from, so
                a visitor using a VPN is filed under the VPN&rsquo;s country. For
                each country we set whether the IP address is kept in full,
                shortened (the last part removed) or not at all. Today it is kept
                in full in Hong Kong and in countries we have not set a rule for,
                shortened in the European Union and the United Kingdom, and in
                every case removed after 7 days. Country, source, campaign tags
                and device type stay for 2 years without an IP address. The log
                holds no cookie, no scan number, no email address and no
                browser string.
              </p>
              <p className="mt-4 text-muted-foreground">
                Separately, we keep a record of automated visitors, because a
                machine is not a person. When we sort a visit as a bot or an AI
                crawler or agent, we record the time, the page address (without
                anything after a question mark), the program name it reported,
                its IP address, the country and network it belongs to, the page
                it came from (site and page only) and a short list of technical
                headers. Its IP address is removed after 7 days, and the headers
                and detailed network information after 30 days; the program name,
                the page, the country and the result of the sorting stay, so we
                can tell which programs read our site. The
                record never holds cookies or login details, and images, fonts and
                other page files are not logged. We do not use it to block or
                challenge anyone.
              </p>
              <p className="mt-4 text-muted-foreground">
                We sort each visit into person, search or other bot, AI crawler or
                AI agent, or unknown, using a written list of rules that look at
                the program name, the kind of network, and whether the request
                has the headers every ordinary browser sends. Anything we cannot
                place is treated as a person and goes to the visit log, not the
                bot record. The sorting is not perfect: a program can pretend to
                be a browser, and a person who hides their browser details can
                look like a bot. If you think a visit of yours was wrongly sorted
                as a bot, contact us and we will delete it.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                2.4 Your Saved Scan Result
              </h3>
              <p className="text-muted-foreground">
                The free scan runs in your browser and shows you the results
                there. We do not save the result unless you ask for your report.
                When you enter your email address and tick the box to save your scan
                result, we save the full result, meaning the technical details
                your browser reported such as IP address, device, browser,
                language, screen and fingerprint-style values, together with your
                email address, for 12 months, so your report can show it. If you
                leave without giving an email address, we do not save the result
                (see section 2.0 for what pressing Scan me sends). We only count, without personal data, how many visitors
                finish a scan and how many ask for a report, through our analytics
                if you accepted analytics cookies.
              </p>
              <p className="mt-4 text-muted-foreground">
                A saved scan is personal data. After you save it we show you a
                scan number, and it is in your report email. To have a saved scan
                deleted, write to{" "}
                <a
                  href="mailto:privacy@myprivacytool.io"
                  className="text-brand underline hover:text-foreground"
                >
                  privacy@myprivacytool.io
                </a>{" "}
                with your scan number or the email address you used.
              </p>

              {learningEventsEnabled() && (
                <>
                  <h3 className="mt-6 text-xl font-semibold text-foreground">
                    2.4A Your Answers About a Hexagon
                  </h3>
                  <p className="text-muted-foreground">
                    If you accepted analytics in the cookie banner, and you press
                    an answer button on a hexagon in your scan (for example
                    &ldquo;Yes, that&rsquo;s me&rdquo; or &ldquo;Not me&rdquo;), we
                    record your answer, which hexagon it was about, which look the
                    hexagon had, and how sure we said we were. We also record that
                    the hexagon was shown to you. Closing a prompt, or tapping a
                    hexagon without answering, records nothing. If you did not
                    accept analytics, nothing is sent.
                  </p>
                  <p className="mt-4 text-muted-foreground">
                    We do not record what we found (for example your city or your
                    internet provider), your IP address, your email address or
                    anything that names you. So that one visitor is not counted
                    twice, your browser makes a random code and keeps it in its own
                    storage. The code is not linked to your email address, your
                    scan number or any account.
                  </p>
                  <p className="mt-4 text-muted-foreground">
                    We use the answers only as counts, to see how often our guesses
                    are right. A person may change how sure we say we are about a
                    hexagon, and only after at least 30 people have answered about
                    it. We do not make decisions about you from your answers. We
                    keep each answer for about 90 days. After that it is turned
                    into a daily count that no longer contains the random code.
                  </p>
                  <p className="mt-4 text-muted-foreground">
                    To stop, withdraw your consent in the cookie settings, or clear
                    this site&rsquo;s data in your browser. To ask us to delete the
                    answers linked to your random code, write to{" "}
                    <a
                      href="mailto:privacy@myprivacytool.io"
                      className="text-brand underline hover:text-foreground"
                    >
                      privacy@myprivacytool.io
                    </a>{" "}
                    and we will tell you how to find it.
                  </p>
                </>
              )}

              {recognitionFlagOn() && (
                <>
                  <h3 className="mt-6 text-xl font-semibold text-foreground">
                    2.5 Recognising Your Device
                  </h3>
                  <p className="text-muted-foreground">
                    If you choose to, we can tell you when we recognise the device
                    you are using from the technical details its browser shows us,
                    without using a cookie. We do this in the open: when it happens
                    we show you that we recognised you, which details we used and
                    how, and what you can do about it, including asking us to
                    delete it. We do not recognise your device in the background.
                    If you do nothing, we do not link a visit to you. Recognising a
                    device is only used with your consent, and you can withdraw it
                    at any time by contacting us or deleting your scan number
                    record.
                  </p>
                </>
              )}

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                {recognitionFlagOn() ? "2.6" : "2.5"} Information from Third Parties
              </h3>
              <p className="text-muted-foreground">
                We may receive information about you from third-party sources,
                including:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  Data brokers and public records databases (for scan results)
                </li>
                <li>
                  Analytics partners (aggregated, anonymized data about website
                  usage)
                </li>
                <li>Marketing partners (for audience insights)</li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                2A. Information We Do Not Collect
              </h2>
              <p className="text-muted-foreground">
                We do not collect your date of birth or your street address for our
                free scan or waitlist. If a paid plan later requires a billing
                address, we will tell you at the point of collection and keep it
                only as long as tax and accounting law requires.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                2B. Partners We Are Considering
              </h2>
              <p className="text-muted-foreground">
                We are considering a licensed broker-data vendor to help check
                whether your details appear in data-broker listings. It is
                planned and not yet active: no data is sent to any such vendor
                today. Before we switch one on, we will name it in this policy
                and in our DPA, and say what it receives. The vendor has not yet
                been chosen.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                3. How We Use Your Information
              </h2>
              <p className="text-muted-foreground mb-4">
                We use your information for the following purposes:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Service Delivery:</strong> Performing privacy scans,
                  generating exposure reports (and, when paid plans open, managing your account)
                </li>
                <li>
                  <strong>Customer Support:</strong> Responding to inquiries,
                  troubleshooting issues (and, when paid plans open, sending account updates)
                </li>
                <li>
                  <strong>Billing & Payments:</strong> When paid plans open,
                  processing subscription payments and generating invoices. We
                  do none of this today
                </li>
                <li>
                  <strong>Marketing:</strong> Sending promotional emails, product
                  announcements (with your consent)
                </li>
                <li>
                  <strong>Analytics & Improvement:</strong> Understanding how
                  our services are used to improve product features
                </li>
                <li>
                  <strong>Follow-up Communications:</strong> Contacting you about
                  your scan, waitlist or conversation, and measuring which
                  campaigns bring people to our site
                </li>
                <li>
                  <strong>Legal Compliance:</strong> Complying with laws,
                  regulations, and legal requests
                </li>
                <li>
                  <strong>Fraud Prevention:</strong> Detecting and preventing
                  unauthorized access and fraudulent activity
                </li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                4. Legal Basis for Processing (GDPR/PDPA)
              </h2>
              <p className="text-muted-foreground mb-4">
                Under GDPR and PDPA, we process personal data on the following
                legal bases:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Consent:</strong> Where you have explicitly agreed
                  (e.g., marketing emails)
                </li>
                <li>
                  <strong>Contract:</strong> To fulfill our obligations under
                  your service agreement
                </li>
                <li>
                  <strong>Legal Obligation:</strong> To comply with applicable
                  laws and regulations
                </li>
                <li>
                  <strong>Legitimate Interests:</strong> To improve services,
                  prevent fraud, and maintain security
                </li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                5. Data Sharing & Disclosure
              </h2>
              <p className="text-muted-foreground">
                We do NOT sell your personal data. Who receives your data is
                listed below, written from the list the site checks every
                outgoing call against; after it come the other cases in which we
                share information.
              </p>
              <PrivacyRecipients />
              <h3 className="mt-6 text-xl font-semibold text-foreground">
                Other sharing
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Email Breach Checks:</strong> We do not currently check
                  whether your email address appears in data breaches. If we
                  start, we will add the company to the list above and say what we
                  send to it.
                </li>
                <li>
                  <strong>AI Model Providers:</strong> When you send us a message
                  through a messaging channel, we may send the text of that message
                  to an AI language model run by a third-party provider, for
                  example to work out what you are asking about, or to write a
                  reply when you ask for help (through the HELP button, by email
                  to our support address, or in a messaging channel). We remove
                  email addresses and phone numbers from the text first, and we do
                  not add your name, contact details or scan results to it. We
                  cannot remove everything: if you type your name, address or
                  other details into a help message, that text goes to the
                  provider too, so please leave out anything you do not want
                  shared. Support replies are written by an AI and we say so in
                  each reply. The AI cannot change your account, give refunds or
                  delete data. We choose
                  AI providers and models, open-source or closed-source and from
                  any country, to fit the business and technical need, and we change
                  them over time. The providers in use are always named in the
                  sub-processor list of our DPA. The free scan on our website and
                  Alice's spoken guidance do not send anything to an AI provider.
                </li>
                <li>
                  <strong>Legal Authorities:</strong> When required by law or to
                  protect rights and safety
                </li>
                <li>
                  <strong>Business Partners:</strong> With your explicit consent
                  for specific partnerships
                </li>
              </ul>
              <p className="mt-4 text-muted-foreground">
                All service providers are bound by confidentiality agreements and
                data processing addendums (DPA).
              </p>
            </section>

            <section className="mb-8" id="scan-consent">
              <h2 className="text-2xl font-bold text-foreground">
                5A. What You Agree To When You Press Scan me
              </h2>
              <p className="text-muted-foreground">
                MyPrivacyTOOL does what trackers do, with your permission, in the
                open, then shows you what it reveals and how to stop it. This is
                the exact text above the Scan me button (wording version{" "}
                {CONSENT_CONFIG.consent_version}). Pressing the button is the
                agreement; there is no toggle and no second click:
              </p>
              <blockquote className="mt-4 border-l-4 border-surface-border pl-4 text-muted-foreground" data-testid="consent-text-a">
                {renderConsent("en").plain}
              </blockquote>
              <p className="mt-4 text-muted-foreground">
                We record that you agreed, with the version and a fingerprint of
                the exact words you saw, against your scan number. The record
                holds no IP address and no email address.
              </p>
              <ul className="mt-4 list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  Before you press Scan me, no outside service receives anything
                  about you from the scan, except the services our own pages need
                  to be delivered, which are listed above as run before you
                  press.
                </li>
                <li>
                  The bot check on the scan loads when you press Scan me, and the
                  check of your public network address through your browser
                  (WebRTC) runs inside the scan, not when the page loads.
                </li>
                <li>
                  Our pages serve their fonts from our own site, not from an
                  outside font service.
                </li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                6. Data Retention
              </h2>
              <p className="text-muted-foreground">
                We retain your personal data for as long as necessary to provide
                services and comply with legal obligations:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Account Data:</strong> Your email address, linked scans and
                  consent record are kept until you delete your account with
                  "Delete my account and all scans", which deletes them. A linked
                  scan's saved result is also deleted automatically 12 months
                  after the scan. When paid
                  plans open, billing data will be kept for the duration of your
                  subscription plus 30 days
                </li>
                <li>
                  <strong>Scan Results:</strong> Per-session scan results for
                  submitted handles are deleted automatically after 24 hours.
                  A scan you link to your free account is kept until you delete the account or the scan, and its saved result
                  is deleted automatically 12 months after the scan. When paid plans open, results
                  saved to an account may be retained for up to 2 years for
                  historical comparison and reporting
                </li>
                <li>
                  <strong>Saved Web Scans:</strong> The full result of a scan you
                  chose to save with your email address (see section 2.4) is
                  kept for 12 months, then deleted automatically. To ask for
                  earlier deletion, contact us with your scan number or the email
                  address you used
                </li>
                <li>
                  <strong>Report Delivery Record:</strong> The delivery record
                  for a scan (the email address you gave and the status of your
                  report) is kept 7 days after your report is delivered, then
                  deleted, unless you keep your scan
                </li>
                <li>
                  <strong>Server Request Logs:</strong> The log of page requests
                  is split in two (see section 2.3). The visit log keeps the
                  IP address for up to 7 days, and country, source, campaign tags
                  and device type for 2 years without it. The bot and AI record
                  keeps the IP address for 7 days and the headers for 30 days.
                  To ask for earlier deletion of a visit, contact us with the
                  approximate time and your IP address
                </li>
                <li>
                  <strong>Messaging Conversation State:</strong> Retained for 7
                  days of inactivity in our messaging system; the CRM record
                  remains until you ask us to delete it or unsubscribe
                </li>
                <li>
                  <strong>Support Requests:</strong> The text of your help
                  messages is kept for 90 days. A help case with no activity for
                  6 months is deleted, whatever state it is in. One-time codes we
                  send to confirm it is you expire within 15 minutes and are
                  deleted the next day. To have a case deleted sooner, email
                  privacy@myprivacytool.io
                </li>
                <li>
                  <strong>Email Given in Telegram:</strong> An address you type
                  in Telegram and do not confirm is deleted after 24 hours. The
                  record of your consent (a scrambled code of the address, the
                  channel, the times and the wording version) is kept for 24
                  months, or until you ask us to delete it. An address on our list
                  of addresses we never email stays on it as a scrambled code only,
                  so that we keep honouring your request
                </li>
                <li>
                  <strong>Newsletter, Waitlist & Lead Records:</strong> Retained
                  for 24 months after your last engagement with us, or until you
                  unsubscribe or ask us to delete them, whichever is earlier
                </li>
                <li>
                  <strong>Engagement Records:</strong> Retained for as long as
                  needed to measure how our scan workflow performs, then deleted
                  or anonymised
                </li>
                <li>
                  <strong>Billing Records:</strong> We hold none today. When
                  paid plans open, billing records will be kept for 7 years
                  (legal requirement)
                </li>
                <li>
                  <strong>Analytics Data:</strong> Aggregated data retained for
                  12 months
                </li>
              </ul>
              <p className="mt-4 text-muted-foreground">
                You may request deletion of your data at any time, subject to
                legal retention requirements.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6B. Connected accounts (GitHub, Reddit, Google)
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground" data-testid="connected-accounts">
                <li>
                  <strong>GitHub:</strong> when you connect, we ask GitHub for the <code>read:user</code> permission only and read your public profile
                  activity. We keep your GitHub account number and an encrypted access token (and refresh token) until you disconnect (we delete them automatically if the token is not used for 90 days), and we stop using the token 90 days after you
                  connected, until you connect again; a copy of the
                  snapshot we derive for 24 hours; and a signed session cookie in your browser for 7 days. The snapshot holds derived values only
                  (languages, topics, counts and a role label), not your email address, name, username, location, company or picture.
                </li>
                <li>
                  <strong>Reddit:</strong> works the same way: encrypted token until you disconnect (not used after 90 days without connecting again, and deleted automatically if not used for 90 days), a 24-hour copy of the derived snapshot and a 7-day
                  session cookie.
                </li>
                <li>
                  <strong>Google:</strong> after you agree, we use Google&rsquo;s token to read your verified email address and then revoke it. We keep only a
                  signed session cookie for 1 hour. Nothing is stored on our servers.
                </li>
                <li>
                  <strong>Your controls:</strong> disconnecting GitHub or Reddit deletes the stored token, revokes our access at the provider, clears the
                  24-hour copy and ends the session. If your 7-day session has ended, you can still remove the stored connection: sign in with the provider
                  again on the Connect page (or its &ldquo;remove&rdquo; link) and we delete the token and the copy and revoke our access, without
                  reading your profile, saving anything new or signing you in. If the provider tells us you revoked access, we delete our copy of the
                  token. Even if you do not disconnect, we automatically delete a stored GitHub or Reddit token that has not been used for 90 days.
                  The cookies are named in the Cookie Policy.
                </li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6A. Retention by Relationship
              </h3>
              <p className="text-muted-foreground">
                Whatever personal data we hold about you without a relationship,
                your scan or your IP address from a visit, is gone within{" "}
                {CONSENT_DAYS} days. What we keep depends on what you choose:
              </p>
              <ul className="mt-4 list-inside list-disc space-y-2 text-muted-foreground" data-testid="retention-by-relationship">
                <li>
                  <strong>You ran a free scan and did not sign up:</strong> your
                  personal record (the scan, the email address you gave, the
                  delivery record and the list of who saw what during your scan)
                  is deleted {CONSENT_DAYS} days after your report is delivered.
                  You can delete it sooner, free, with your scan number. We
                  email you 24 hours and 4 hours before, each time with a
                  one-click link to keep your scan or sign up and the exact
                  deletion time, and once more when it is done. After that we
                  cannot tell whose it was. We keep only counts that contain no
                  personal data, such as how many scans finished.
                </li>
                <li>
                  <strong>You kept your scan or signed up:</strong> we keep your record until you delete it or ask us to. A saved scan
                  result is different: it is deleted automatically 12 months after
                  the scan. It includes the technical details your browser
                  reported, such as your IP address.
                </li>
                <li>
                  <strong>You are a paying customer:</strong> paid plans are not
                  open today. When they open, records for a paying customer are
                  kept for as long as the plan runs, with the periods in this
                  section.
                </li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                7. Your Data Rights
              </h2>
              <p className="text-muted-foreground mb-4">
                Depending on your location, you have the following rights:
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                GDPR Rights (EU/UK/EEA):
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Right of Access:</strong> Obtain a copy of your
                  personal data
                </li>
                <li>
                  <strong>Right to Rectification:</strong> Correct inaccurate
                  data
                </li>
                <li>
                  <strong>Right to Erasure:</strong> Request deletion of your
                  data ("Right to be Forgotten")
                </li>
                <li>
                  <strong>Right to Restrict Processing:</strong> Limit how we
                  use your data
                </li>
                <li>
                  <strong>Right to Data Portability:</strong> Receive your data
                  in a machine-readable format
                </li>
                <li>
                  <strong>Right to Object:</strong> Opt out of marketing and
                  certain processing activities
                </li>
                <li>
                  <strong>Right to Withdraw Consent:</strong> Revoke permission
                  for specific processing
                </li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                CCPA Rights (California):
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Right to Know: Request access to your personal information</li>
                <li>
                  Right to Delete: Request deletion of your personal information
                </li>
                <li>
                  Right to Opt Out: Opt out of the sale of personal information
                </li>
                <li>
                  Right to Non-Discrimination: We will not discriminate against
                  you for exercising your rights
                </li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                PDPO Rights (Hong Kong):
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Right to Access: Obtain access to your personal data</li>
                <li>
                  Right to Correction: Request correction of inaccurate data
                </li>
                <li>
                  Right to Erasure: Request deletion of your personal data
                </li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                PDPA Rights (Singapore):
              </h3>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Right to Access: Obtain access to your personal data</li>
                <li>
                  Right to Correction: Request correction of inaccurate data
                </li>
                <li>
                  Right to Opt Out: Opt out of marketing communications
                </li>
              </ul>

              <p className="mt-6 text-muted-foreground">
                To exercise any of these rights, contact us at{" "}
                <a
                  href="mailto:privacy@myprivacytool.io"
                  className="text-brand underline hover:text-foreground"
                >
                  privacy@myprivacytool.io
                </a>{" "}
                with your request. We will respond within 30 days.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                8. Data Security
              </h2>
              <p className="text-muted-foreground">
                We implement industry-standard security measures to protect your
                personal data:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Encryption:</strong> All data transmitted over HTTPS
                  (TLS 1.3)
                </li>
                <li>
                  <strong>At-Rest Encryption:</strong> Sensitive data encrypted
                  in our databases (the database provider encrypts stored data
                  at platform level)
                </li>
                <li>
                  <strong>Access Controls:</strong> Role-based access to
                  sensitive data
                </li>
                <li>
                  <strong>Security Review:</strong> We reviewed our servers and
                  database settings in October 2026 and fixed what we found. We
                  have no fixed audit schedule
                </li>
                <li>
                  <strong>Incident Response:</strong> We keep a short written
                  checklist for investigating a problem and rolling back a bad
                  release. We do not yet have a full incident response plan or
                  run practice drills
                </li>
              </ul>
              <p className="mt-4 text-muted-foreground">
                While we take security seriously, no method of transmission over
                the Internet is 100% secure. We cannot guarantee absolute
                security.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                9. International Data Transfers
              </h2>
              <p className="text-muted-foreground">
                We are based in Hong Kong and store data on servers in multiple
                regions. If you are located in the EU/EEA, your data will be
                transferred outside the EEA. We ensure adequate protection through:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Standard Contractual Clauses (SCCs):</strong> EU-approved
                  contractual safeguards for data transfers
                </li>
                <li>
                  <strong>Data Processing Agreements (DPA):</strong> Binding
                  agreements with all service providers
                </li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                10. Cookies & Tracking Technologies
              </h2>
              <p className="text-muted-foreground">
                We use cookies and similar technologies to enhance your experience.
                See our Cookie Policy for detailed information.
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  <strong>Essential Cookies:</strong> Required for site
                  functionality
                </li>
                <li>
                  <strong>Analytics Cookies:</strong> Track usage patterns (through the
                  analytics services named in section 5). Analytics events are only sent after you allow
                  analytics in our consent manager
                </li>
                <li>
                  <strong>Marketing Cookies:</strong> Support targeted advertising
                  (with consent)
                </li>
              </ul>
              <p className="mt-4 text-muted-foreground">
                You can control cookie preferences in our Cookie Management Center
                or your browser settings.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                11. Third-Party Links
              </h2>
              <p className="text-muted-foreground">
                Our website may contain links to third-party websites. We are not
                responsible for their privacy practices. We encourage you to review
                their privacy policies before providing personal data.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                12. Children's Privacy
              </h2>
              <p className="text-muted-foreground">
                Our services are not intended for individuals under 16 years old.
                We do not knowingly collect personal data from children. If we
                become aware of such collection, we will delete the data
                immediately.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                13. Privacy Policy Changes
              </h2>
              <p className="text-muted-foreground">
                We may update this Privacy Policy periodically. We will notify you
                of significant changes via email or a prominent notice on our
                website. Your continued use of our services indicates acceptance
                of the updated policy.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                14. Contact Information
              </h2>
              <p className="text-muted-foreground">
                If you have questions or concerns about this Privacy Policy,
                please contact us:
              </p>
              <div className="mt-4 space-y-2 text-muted-foreground">
                <p>
                  <strong>Email:</strong>{" "}
                  <a
                    href="mailto:privacy@myprivacytool.io"
                    className="text-brand underline hover:text-foreground"
                  >
                    privacy@myprivacytool.io
                  </a>
                </p>
                <p>
                  <strong>Mailing Address:</strong>
                  <br />
                  MyPrivacyTOOL Ltd.
                  <br />
                  Hong Kong
                </p>
                <p>
                  <strong>Data Protection Officer (DPO):</strong> Contact us at
                  the above email
                </p>
              </div>
            </section>

            <section className="mb-8">
              <HkPolicyBlocks copy={HK_POLICY_EN} id={HK_POLICY_ANCHOR.en} />
              <HkPolicyBlocks copy={HK_POLICY_ZH} id={HK_POLICY_ANCHOR.zh} />
            </section>

            {/* MPC-7645: shown only while the referral programme is on, so the policy goes live in the same flip as the feature. Draft wording for Chris and a lawyer. */}
            {referralsEnabled() && (
              <section className="mb-8" id="referrals">
                <h2 className="mt-8 text-2xl font-bold text-foreground">16. Inviting Friends (Referral Programme)</h2>
                <p className="text-muted-foreground">
                  If you invite friends, we give you a personal referral code and a private link, both in your report email. We keep your code, how many friends signed up through it and how many got their first report, and the number of free Pro months you have earned. We do not keep your friends&apos; names, and we never tell you or them anything about each other&apos;s results.
                </p>
                <h3 className="mt-4 text-xl font-semibold text-foreground">If you ask us to email a friend</h3>
                <p className="text-muted-foreground">
                  You give us the address. We send that person one email saying someone who uses MyPrivacyTOOL asked us to, without saying who. On our servers we keep only a SHA-256 hash of the address, not the address itself, so we can tell if you invite the same person twice and match them if they later sign up through your link. The hash is a lookup code, not anonymous: anyone who already has a guess of an address can check it against the hash. To send the email we pass the address to our email provider, which keeps delivery records under its own retention (section 5). The unsubscribe link in the email contains the address, so it can appear in request logs when that person uses it. We check it against our opt-out and suppression lists first, send no reminders, and the email has an unsubscribe link that stops us ever emailing that address. You may invite up to 10 people in total. Only invite people who would expect to hear from you.
                </p>
                <h3 className="mt-4 text-xl font-semibold text-foreground">If someone invites you</h3>
                <p className="text-muted-foreground">
                  Using a friend&apos;s link is your choice. If you run a scan through it, the person who invited you is emailed that a friend they invited got their first report, and earns a free month of Pro. Their invite page shows only counts: how many friends signed up and how many got their first report. They are not told who you are or anything about your results. You can ask us to delete your data at any time, which also removes the link between you and your friend.
                </p>
                <p className="text-muted-foreground">We keep referral records for as long as the accounts they belong to, and delete them with the account. Write to privacy@myprivacytool.io to see or delete yours.</p>
              </section>
            )}

            <section className="mb-12 rounded-lg bg-muted p-6">
              <h3 className="mb-4 text-lg font-semibold text-foreground">
                Your Privacy Rights Under Law
              </h3>
              <p className="text-muted-foreground">
                If you believe we have violated your privacy rights, you have the
                right to lodge a complaint with your local data protection
                authority. For EU/UK residents, this includes the Information
                Commissioner's Office (ICO).
              </p>
            </section>
          </div>
        </div>
      </main>
    </>
  );
};

export default Privacy;
