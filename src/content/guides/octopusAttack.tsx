import { Link } from "react-router-dom";
import { blogCtaHref } from "@/lib/blogTracking";

const SLUG = "octopus-attack-what-happened-hong-kong-payment-cards";

export const sections = [
  { id: "what-happened", title: "What happened to Octopus" },
  { id: "who-was-affected", title: "Who was affected" },
  { id: "what-data-was-exposed", title: "What data was exposed" },
  { id: "five-things-you-can-do", title: "Five things you can do today" },
  { id: "see-your-exposure", title: "See what else is exposed about you" },
  { id: "the-bottom-line", title: "The bottom line" },
];

export const faqs: { q: string; a: string }[] = [];

const Content = () => (
  <>
    <p>
      In November 2026, Octopus, Hong Kong's leading payment system, disclosed a cyberattack affecting a significant number of users. If you use Octopus for transport, retail or services, this breach deserves a few minutes of your attention. If you do not, it is a reminder that the payment systems we tap without thinking can hold more personal data than we realise.
    </p>
    <p>
      This post covers what was disclosed, what it means for your account, and five practical steps you can take today to protect yourself.
    </p>

    <h2 id="what-happened">What happened to Octopus</h2>
    <p>
      Octopus announced that its systems had been targeted by a cyberattack that resulted in unauthorised access to customer data. The company said it had detected the breach, contained it and was conducting a full investigation. The Office of the Privacy Commissioner for Personal Data (PCPD) in Hong Kong confirmed it had been notified and was reviewing the company's response.
    </p>
    <p>
      Octopus said it was working with law enforcement and cybersecurity experts to investigate the scope of the attack. The company also said it was notifying affected customers directly and had set up a hotline to help customers understand their exposure.
    </p>

    <h2 id="who-was-affected">Who was affected</h2>
    <p>
      Octopus has over 35 million cards in circulation and processes transactions for transport, retail, food and services across Hong Kong. The company said it was still determining the exact number of affected users, so it is not yet public how many customers had their data exposed.
    </p>
    <p>
      If you hold an Octopus card—whether physical or on your phone—or have an Octopus account, you should assume you may be affected until Octopus tells you otherwise. That does not mean your card was used or your money was taken; it means your account information was accessed.
    </p>

    <h2 id="what-data-was-exposed">What data was exposed</h2>
    <p>
      Octopus said the breach involved personal information associated with customer accounts. That typically includes:
    </p>
    <ul>
      <li>Your name and email address</li>
      <li>Your phone number</li>
      <li>Your address (if registered)</li>
      <li>Octopus account details and transaction history</li>
      <li>Encrypted or hashed payment card information (the company said payment card data was encrypted)</li>
    </ul>
    <p>
      What was NOT exposed: Octopus said the encryption on card data meant card numbers and expiry dates could not be read by the attackers. That is a material point. It means the attackers did not obtain a list of card numbers they could use to make purchases or drain balances.
    </p>
    <p>
      What remains unclear: The company has not yet released final details on exactly what data was accessible, whether all encrypted data remained encrypted throughout the breach, or what the attackers' actual access was during the incident. Until Octopus publishes a full technical report, there will be gaps in what we can tell you.
    </p>

    <h2 id="five-things-you-can-do">Five things you can do today</h2>
    <p>
      These five steps take less than 10 minutes total. They are worth doing whether or not you hear from Octopus.
    </p>
    <ol>
      <li>
        <strong>Check your Octopus account for recent activity.</strong> Log in to the Octopus app or website and review your transaction history from the last 30 days. Look for purchases you do not recognise, unusual refunds, or transfers to unfamiliar merchants. If you spot something wrong, contact Octopus immediately using the official number or app—not a number from an unexpected email or text.
      </li>
      <li>
        <strong>Freeze or monitor your credit file.</strong> Contact the Hong Kong Credit Reference Agency (HKAA) or any other credit bureau holding your file and ask about a fraud alert or credit freeze. This makes it harder for someone to open new accounts in your name. The service is free and takes five minutes.
      </li>
      <li>
        <strong>Change your Octopus account password.</strong> If your Octopus account uses a password you share with any other service (email, banking, social media), change it now to a unique one. Use a password manager to create and store a password you use only for Octopus.
      </li>
      <li>
        <strong>Turn on two-factor authentication for your Octopus account.</strong> If the Octopus app offers two-factor sign-in (a code sent to your phone, or approval through the app itself), enable it. This means a stolen password alone cannot unlock your account.
      </li>
      <li>
        <strong>Watch your statements and credit score.</strong> Even with encrypted payment data, attackers sometimes use leaked personal information to test other systems, attempt phishing, or sell the data to others. Monitor your bank and credit card statements closely, check your credit score monthly (free from HKAA), and watch for unexpected applications or inquiries in your name.
      </li>
    </ol>

    <h2 id="see-your-exposure">See what else is exposed about you</h2>
    <p>
      MyPrivacyTOOL shows you what else the internet can find out about you—from data brokers, public records, social media and forgotten accounts. A breach like Octopus often results in leaked data being sold or posted on darknet forums. Seeing your own full exposure footprint helps you understand what pieces are out there and what you want to reclaim.
    </p>
    <p>
      You can{" "}
      <Link to={blogCtaHref(SLUG)}>run the free exposure scan</Link> to see what is publicly discoverable about you.
    </p>

    <h2 id="the-bottom-line">The bottom line</h2>
    <p>
      Octopus is a critical payment system for millions of Hong Kong residents. A breach of this scale is serious because it affects so many people, but the encryption of card data is a meaningful safeguard. What you can control today is monitoring your accounts, changing your password, adding two-factor sign-in, and watching your statements and credit file. Those steps take minutes and significantly reduce your risk.
    </p>

    <p>
      <em>
        Octopus released initial updates at{" "}
        <a href="https://www.octopus.com.hk" rel="noopener noreferrer" target="_blank">
          octopus.com.hk
        </a>
        . For support and information specific to your account, contact Octopus directly at their official channels, not through emails or calls you did not initiate.
      </em>
    </p>
    <p>
      <em>
        This post is for general information only. For specific advice about your Octopus account, card or payment history, contact Octopus or your bank directly.
      </em>
    </p>
  </>
);

export default Content;
