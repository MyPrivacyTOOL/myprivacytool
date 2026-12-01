import { Link } from "react-router-dom";
import { blogCtaHref } from "@/lib/blogTracking";

const SLUG = "octopus-cyberattack-november-2026-what-happened-what-stayed-safe";

export const sections = [
  { id: "what-octopus-said-happened", title: "What Octopus said happened" },
  { id: "what-stayed-safe", title: "What stayed safe" },
  { id: "built-in-protections", title: "Built-in protections in Octopus Wallet" },
  { id: "what-to-do-now", title: "What to do now" },
  { id: "see-more", title: "If you want to see more of what is out there about you" },
  { id: "bottom-line", title: "The bottom line" },
];

export const faqs: { q: string; a: string }[] = [];

const Content = () => (
  <>
    <p>
      On November 27, 2026, Octopus announced it had experienced a cyberattack that exposed personal data for approximately 7,500 customers and contact details for about 22,000 merchants. If you use Octopus in Hong Kong, or travel there often, it is worth a few minutes to understand what was exposed, what was not, and what you can do today.
    </p>
    <p>
      This post sticks to what Octopus reported, makes clear what it did not report, and covers three practical steps that work whether or not your details were involved.
    </p>

    <h2 id="what-octopus-said-happened">What Octopus said happened</h2>
    <p>
      According to Octopus, the breach on November 27, 2026 involved unauthorised access to systems. Here is what Octopus said was exposed:
    </p>
    <ul>
      <li>
        <strong>Customer data:</strong> Names and photographs, plus bank codes and top-up amounts for some Automatic Add Value Service (AAVS) users.
      </li>
      <li>
        <strong>Merchant data:</strong> Contact persons' names, job titles, email addresses, and phone numbers.
      </li>
    </ul>
    <p>
      Octopus also confirmed it was notifying affected users directly by email or SMS.
    </p>

    <h2 id="what-stayed-safe">What stayed safe</h2>
    <p>
      Octopus was explicit about what did <em>not</em> leak. The company stated that:
    </p>
    <ul>
      <li>No credit card or bank account information was compromised.</li>
      <li>No customer financial losses have been identified.</li>
      <li>Octopus cards, Mobile Octopus, and Octopus Wallets remain safe to use.</li>
      <li>Core payment functions continue to run normally, with minor features temporarily restricted as a precaution.</li>
    </ul>
    <p>
      These statements matter because they set a boundary: the breach was real, but the systems most people rely on (card balances, wallets, payment ability) were not compromised.
    </p>

    <h2 id="built-in-protections">Built-in protections in Octopus Wallet</h2>
    <p>
      Octopus Wallet uses several protections designed to stop attackers, even if they have your credentials:
    </p>
    <ul>
      <li>
        <strong>Authentication:</strong> Octopus Wallet uses passwords or device biometrics (fingerprint or iris). On Android, biometric authentication is handled by the phone's operating system, not stored in the wallet itself.
      </li>
      <li>
        <strong>Device security:</strong> On Android, the app blocks rooted or tampered devices and disables screen mirroring, capturing and recording on login, payment and sensitive screens.
      </li>
      <li>
        <strong>Lost-device controls:</strong> Failed login attempts lock the wallet. Access from a lost phone can be disconnected from another device or suspended immediately.
      </li>\n      <li>
        <strong>Official messaging:</strong> Octopus uses sender IDs #Octopus and #OctopusOTP for official SMS. The company never asks for passwords, account details or credit card info via links in texts or emails.
      </li>
    </ul>

    <h2 id="what-to-do-now">What to do now</h2>
    <p>
      These three steps are quick. Do them whether or not you hear from Octopus.
    </p>
    <ol>
      <li>
        <strong>Watch for phishing.</strong> Treat unexpected texts, emails, calls or links claiming to be from Octopus with caution. Never share verification codes or login details with anyone, even if they say they are from Octopus. Octopus will never ask for these by text, email or unexpected call.
      </li>
      <li>
        <strong>Check your account activity and FPS transactions.</strong> Log into your Octopus Wallet or card account and review recent activity. Watch your Faster Payment System (FPS) proxy IDs, and double-check any FPS payment links before you send money. If something looks wrong, contact Octopus using the official number: 2266 2222 (press 6 after language selection for data security enquiries).
      </li>
      <li>
        <strong>Use a unique password if you have an Octopus online account.</strong> If your Octopus login shares a password with any other account, change it to a password you use nowhere else. A password manager makes this easy: it creates and remembers a different password for each account.
      </li>
    </ol>

    <h2 id="see-more">If you want to see more of what is out there about you</h2>
    <p>
      MyPrivacyTOOL shows you what the internet can find out about you, including whether your name, phone number or email are on public records, in data broker lists or in breach databases. You can{\" \"}\n      <Link to={blogCtaHref(SLUG)}>run the free scan</Link>.\n    </p>

    <h2 id="bottom-line">The bottom line</h2>
    <p>
      Octopus was breached, and some customer and merchant data was exposed. But the company was clear about what was <em>not</em> taken: your wallet balance, your credit cards, your bank account. The protections built into Octopus Wallet—biometric auth, device security, lost-device controls—make it harder for anyone with stolen credentials to actually use them. Watch for phishing, review your account, use a unique password, and check your FPS links. That is sensible practice after any breach.\n    </p>

    <p>
      <em>\n        Sources: Octopus official statement, November 27, 2026; Hong Kong's Office of the Privacy Commissioner for Personal Data; Octopus app security documentation.\n      </em>\n    </p>\n    <p>\n      <em>\n        This post is for general information only. For specific advice about your Octopus account, contact Octopus at 2266 2222 or visit octopus.com.hk using official links only.\n      </em>\n    </p>\n  </>\n);\n\nexport default Content;