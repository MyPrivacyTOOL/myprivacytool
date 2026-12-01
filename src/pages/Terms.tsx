import Seo from "@/components/Seo";
import pageMeta from "@/data/pageMeta.json";

const Terms = () => {
  return (
    <>
      <Seo {...pageMeta["/terms"]} path="/terms" />
      <main className="min-h-screen bg-background">
        <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="prose prose-lg max-w-none">
            <h1 className="mb-2 text-4xl font-bold text-foreground">
              Terms of Service
            </h1>
            <p className="mb-8 text-lg text-muted-foreground">
              Last updated: 29 November 2026
            </p>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                1. Agreement to Terms
              </h2>
              <p className="text-muted-foreground">
                These Terms of Service ("Terms") govern your access to and use of
                MyPrivacyTOOL's website, services, and products (collectively, the
                "Services"). By accessing or using MyPrivacyTOOL, you agree to be
                bound by these Terms. If you do not agree to any part of these
                Terms, you may not use the Services.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                2. Eligibility
              </h2>
              <p className="text-muted-foreground">
                You must be at least 16 years old and have the legal capacity to
                enter into a binding agreement to use the Services. Our Telegram
                bot is for people aged 19 or over: by replying Y you confirm that
                you are. If you are
                using the Services on behalf of an organization, you represent and
                warrant that you have authority to bind that organization to these
                Terms.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                3. User Accounts
              </h2>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                3.1 Account Registration
              </h3>
              <p className="text-muted-foreground">
                A free account is optional: the free scan and waitlist need none.
                If you create one, you sign in with an emailed link and must give
                an email address you control. When paid plans open, you will need
                an account for them and must provide accurate, complete and
                current information.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                3.2 Account Responsibility
              </h3>
              <p className="text-muted-foreground">
                You are responsible for all activity
                under your account and must tell us immediately of any
                unauthorised use or breach of security. We will not be
                responsible for loss or damage resulting from your failure to
                keep your account secure.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                3.3 Account Termination
              </h3>
              <p className="text-muted-foreground">
                We may suspend or terminate an account that
                violates these Terms or is used for fraudulent, abusive or
                illegal activity. You can delete your account and all linked
                scans at any time with "Delete my account and all scans" on
                /account, or by contacting support@myprivacytool.io.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                4. Services Description
              </h2>
              <p className="text-muted-foreground">
                MyPrivacyTOOL provides privacy scanning and exposure assessment
                services. Our Services include:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Free privacy scans to identify your data exposure</li>
                <li>Exposure scoring and privacy risk assessment</li>
                <li>
                  Paid removal and data suppression services (planned, not available today)
                </li>
                <li>Privacy education and guidance resources</li>
                <li>Account monitoring and alerts (planned for a paid tier, not available today)</li>
                <li>
                  Newsletter, waitlist and messaging channels (such as Telegram)
                  for scan follow-up
                </li>
              </ul>
              <p className="mt-4 text-muted-foreground">
                The free homepage scan runs in your browser. Information is only
                sent to us and stored if you choose to submit it (for example your
                email address, a message, or a handle to scan), as described in our{" "}
                <a href="/privacy" className="text-brand underline hover:text-foreground">
                  Privacy Policy
                </a>
                .
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                5. User Obligations
              </h2>
              <p className="text-muted-foreground">
                By using the Services, you agree that you will not:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>
                  Violate any applicable laws, regulations, or third-party rights
                </li>
                <li>
                  Use the Services to scan or obtain data on individuals without
                  their consent
                </li>
                <li>
                  Harass, abuse, or intimidate other users or our employees
                </li>
                <li>
                  Attempt to gain unauthorized access to our systems or networks
                </li>
                <li>
                  Reverse engineer, decompile, or disassemble our Services
                </li>
                <li>
                  Scrape, crawl, or automated data collection from our platform
                </li>
                <li>Transmit malware, viruses, or harmful code</li>
                <li>
                  Interfere with or disrupt the integrity or performance of our
                  Services
                </li>
                <li>Resell or redistribute our Services</li>
                <li>
                  Use the Services for competitive intelligence or market research
                  without permission
                </li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                6. Billing
              </h2>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.1 Free Tier
              </h3>
              <p className="text-muted-foreground">
                Our free privacy scan allows you to check your exposure without
                cost. Free scans are subject to limitations on frequency and scope.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.2 Paid Removal (Not Yet Open)
              </h3>
              <p className="text-muted-foreground">
                Paid plans are not open today. There is no billing, no payment is
                taken and there is no subscription to cancel. A free account, if
                you have one, can be deleted at any time. When paid removal
                opens, you will pay per case and not by subscription. A case is
                one request to remove your listings from broker and
                people-search sites.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.3 What You Pay and When
              </h3>
              <p className="text-muted-foreground">
                When paid removal opens, the price will be set out on our Pricing
                page as a price for the first listing in a case, a price for each
                additional listing in the same case, and a maximum for any one
                case, with the currency. The price that applies to a case is the
                one shown on the Pricing page when you authorise that case.
              </p>
              <p className="mt-4 text-muted-foreground">
                We will charge only for a listing that is confirmed removed. A
                listing is confirmed removed only when two independent checks,
                the listing page and the broker&apos;s own search, both show it
                gone. A listing that is still listed, or that we could not
                confirm either way, is never charged. We will give you a dated
                receipt that shows the result of each check.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.4 Cancellation
              </h3>
              <p className="text-muted-foreground">
                When paid removal opens there will be no subscription and no
                minimum term. You will be able to cancel a case at no charge at
                any time before we submit the first removal request for it. After
                a request has been submitted you can ask us to stop. We will stop
                sending further requests, and you will be charged only for
                listings already confirmed removed.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.5 Refunds
              </h3>
              <p className="text-muted-foreground">
                Because we will charge only for a confirmed removal, there is
                nothing to refund for a listing that was not confirmed. If you
                were charged for a listing and you tell us it is still listed, we
                will check it again, and if it is still listed we will refund the
                charge for that listing in full. We cannot control whether a
                broker lists you again after a removal has been confirmed. Nothing
                in these Terms limits any right you have under consumer law.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.6 Renewal
              </h3>
              <p className="text-muted-foreground">
                Paid removal is not a subscription. There will be no recurring
                charge and nothing is renewed. You will be charged again only if
                you open a new case.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                6.7 Payment, Taxes and Price Changes
              </h3>
              <p className="text-muted-foreground">
                Before any payment is taken we will say here which payment
                provider we use and how taxes are shown. None of it applies
                today. A change to the price applies only to cases you authorise
                after the change; a case you have already authorised keeps the
                price it was authorised at.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                7. Intellectual Property Rights
              </h2>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                7.1 Our IP
              </h3>
              <p className="text-muted-foreground">
                All content, features, and functionality of the Services (including
                software, text, graphics, logos, images, and databases) are owned
                by MyPrivacyTOOL or our licensors and are protected by copyright,
                trademark, and other intellectual property laws.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                7.2 Limited License
              </h3>
              <p className="text-muted-foreground">
                We grant you a limited, non-exclusive, non-transferable license to
                access and use the Services for your personal, non-commercial use.
                This license does not include the right to:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Modify or create derivative works</li>
                <li>Copy or reproduce the content</li>
                <li>Sublicense or transfer rights to others</li>
                <li>Remove any proprietary notices or labels</li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                7.3 User Content
              </h3>
              <p className="text-muted-foreground">
                You retain ownership of any content you submit to the Services. By
                submitting content, you grant MyPrivacyTOOL a worldwide,
                non-exclusive, royalty-free license to use, display, and improve
                that content.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                8. Limitations of Liability
              </h2>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                8.1 Disclaimer of Warranties
              </h3>
              <p className="text-muted-foreground">
                THE SERVICES ARE PROVIDED "AS IS" AND "AS AVAILABLE" WITHOUT
                WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED. WE DISCLAIM ALL
                WARRANTIES, INCLUDING IMPLIED WARRANTIES OF MERCHANTABILITY,
                FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                8.2 Accuracy of Information
              </h3>
              <p className="text-muted-foreground">
                While we strive for accuracy, privacy scan results and exposure
                data may not be complete, accurate, or up-to-date. We do not
                guarantee that:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>All of your data exposure will be detected</li>
                <li>All removal requests will succeed</li>
                <li>Data brokers will comply with removal requests</li>
                <li>Results are current or fully comprehensive</li>
              </ul>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                8.3 Limitation of Damages
              </h3>
              <p className="text-muted-foreground">
                TO THE MAXIMUM EXTENT PERMITTED BY LAW, MYPRIVACYTOOL SHALL NOT BE
                LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR
                PUNITIVE DAMAGES ARISING FROM YOUR USE OF OR INABILITY TO USE THE
                SERVICES, EVEN IF WE HAVE BEEN ADVISED OF THE POSSIBILITY OF SUCH
                DAMAGES.
              </p>
              <p className="mt-4 text-muted-foreground">
                IN NO EVENT SHALL OUR TOTAL LIABILITY EXCEED THE AMOUNT YOU PAID
                FOR THE SERVICES IN THE 12 MONTHS PRECEDING THE CLAIM.
              </p>

              <h3 className="mt-6 text-xl font-semibold text-foreground">
                8.4 Third-Party Data
              </h3>
              <p className="text-muted-foreground">
                Our Services rely on data from third-party sources including data
                brokers and public records. We do not control the accuracy or
                completeness of this data and are not liable for errors or
                omissions in third-party information.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                9. Indemnification
              </h2>
              <p className="text-muted-foreground">
                You agree to indemnify, defend, and hold harmless MyPrivacyTOOL and
                our officers, directors, employees, and agents from any claims,
                damages, losses, or expenses (including legal fees) arising from
                your use of the Services, your violation of these Terms, or your
                violation of any third-party rights.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                10. Data Privacy & Security
              </h2>
              <p className="text-muted-foreground">
                Our collection and use of your personal data is governed by our
                Privacy Policy. By using the Services, you consent to our data
                practices as described in our Privacy Policy.
              </p>
              <p className="mt-4 text-muted-foreground">
                You may only submit your own personal data, or data of others you
                are authorised to act for, such as social handles, email addresses
                and phone numbers. Submitted data is stored and processed as
                described in the Privacy Policy and Cookie Policy. You are
                responsible for protecting any personal data you input into the
                Services. We use industry-standard security measures, but cannot
                guarantee absolute security.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                11. Availability & Service Changes
              </h2>
              <p className="text-muted-foreground">
                We strive to maintain 99% uptime for the Services, but do not
                guarantee uninterrupted availability. We may:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Perform maintenance or updates with or without notice</li>
                <li>
                  Temporarily suspend the Services due to technical issues or
                  security concerns
                </li>
                <li>Modify or discontinue features with reasonable notice</li>
                <li>Implement usage limits or throttling</li>
              </ul>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                12. Termination
              </h2>
              <p className="text-muted-foreground">
                We may terminate or suspend your account and access to the Services
                immediately, without notice or liability, if you:
              </p>
              <ul className="list-inside list-disc space-y-2 text-muted-foreground">
                <li>Violate any provision of these Terms</li>
                <li>Engage in fraudulent or illegal activity</li>
                <li>Harass or abuse other users</li>
                <li>Fail to pay a charge that is due under section 6</li>
              </ul>
              <p className="mt-4 text-muted-foreground">
                Upon termination, your right to use the Services ends immediately.
                We may retain your data as required by law or for legitimate
                business purposes.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                13. Governing Law & Jurisdiction
              </h2>
              <p className="text-muted-foreground">
                These Terms are governed by and construed in accordance with the
                laws of Hong Kong, without regard to conflict of law principles.
                You agree to submit to the exclusive jurisdiction of the courts of
                Hong Kong for any legal proceedings arising from these Terms or the
                Services.
              </p>
              <p className="mt-4 text-muted-foreground">
                If you are located in the EU/EEA or a jurisdiction that does not
                allow such jurisdiction clauses, you may pursue claims in your home
                jurisdiction.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                14. Dispute Resolution
              </h2>
              <p className="text-muted-foreground">
                Before pursuing legal action, we encourage you to contact us at{" "}
                <a
                  href="mailto:support@myprivacytool.io"
                  className="text-brand underline hover:text-foreground"
                >
                  support@myprivacytool.io
                </a>{" "}
                to resolve your dispute informally.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                15. Entire Agreement
              </h2>
              <p className="text-muted-foreground">
                These Terms, along with our Privacy Policy and any other policies
                or guidelines posted on the Services, constitute the entire agreement
                between you and MyPrivacyTOOL regarding the Services and supersede
                all prior agreements and understandings.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                16. Severability
              </h2>
              <p className="text-muted-foreground">
                If any provision of these Terms is found to be invalid or
                unenforceable, that provision will be severed, and the remaining
                provisions will continue in full effect.
              </p>
            </section>

            <section className="mb-8">
              <h2 className="text-2xl font-bold text-foreground">
                17. Contact Us
              </h2>
              <p className="text-muted-foreground">
                If you have questions about these Terms, please contact us:
              </p>
              <div className="mt-4 space-y-2 text-muted-foreground">
                <p>
                  <strong>Email:</strong>{" "}
                  <a
                    href="mailto:support@myprivacytool.io"
                    className="text-brand underline hover:text-foreground"
                  >
                    support@myprivacytool.io
                  </a>
                </p>
                <p>
                  <strong>Mailing Address:</strong>
                  <br />
                  MyPrivacyTOOL Ltd
                  <br />
                  Hong Kong
                </p>
              </div>
            </section>
          </div>
        </div>
      </main>
    </>
  );
};

export default Terms;
