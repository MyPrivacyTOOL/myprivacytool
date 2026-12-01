import { Link } from "react-router-dom";
import { blogCtaHref } from "@/lib/blogTracking";

const SLUG = "prudential-fwd-data-breaches-what-rthk-reported";

export const sections = [
  { id: "what-rthk-reported-prudential", title: "What RTHK reported about Prudential" },
  { id: "what-rthk-reported-fwd", title: "What RTHK reported about FWD Hong Kong" },
  { id: "what-the-report-did-not-say", title: "What the report did not say" },
  { id: "four-things-you-can-do-today", title: "Four things you can do today" },
  { id: "see-more-about-you", title: "If you want to see more of what is out there about you" },
  { id: "the-bottom-line", title: "The bottom line" },
];

// No FAQ block: every incident statement on this page is one RTHK sentence, and an FAQ would add statements RTHK did not make.
export const faqs: { q: string; a: string }[] = [];

const Content = () => (
  <>
    <p>
      On 29 November 2026, RTHK reported that two insurers, Prudential and FWD Hong Kong, had reported data breaches involving customer information. If you hold a policy with either company, that is worth a few minutes of your attention. If you do not, it is a reminder that the accounts we rarely look at deserve the same care as the ones we use every day.
    </p>
    <p>
      This post sticks to what RTHK reported, says plainly what the report did not say, and then covers four steps that make sense whatever the final details turn out to be.
    </p>

    <h2 id="what-rthk-reported-prudential">What RTHK reported about Prudential</h2>
    <p>
      RTHK reported that Prudential posted a notice on its website saying the breach, on Thursday, involved unauthorised access to its servicing portal. According to RTHK, Prudential said services were not impacted and customers could continue to use its customer portal as usual. RTHK also reported that Prudential said it was notifying affected customers and would offer assistance when necessary.
    </p>
    <p>
      RTHK reported that the Office of the Privacy Commissioner for Personal Data said it had been informed of the incident and had launched a compliance check. The Commissioner's office also said, according to RTHK, that the insurer was still checking the number of affected customers and the types of personal data involved.
    </p>

    <h2 id="what-rthk-reported-fwd">What RTHK reported about FWD Hong Kong</h2>
    <p>
      RTHK reported that FWD Hong Kong said on its website that it detected unauthorised activity in some of its online platforms on Tuesday. RTHK reported that FWD said it had shut down or isolated the affected functions to terminate the unauthorised access, while stepping up monitoring measures and launching a digital forensic investigation. RTHK also reported that FWD said it would notify affected customers and sales agents, and that business operations remained normal.
    </p>

    <h2 id="what-the-report-did-not-say">What the report did not say</h2>
    <p>
      RTHK's report does not give a number of affected customers for either company, and it does not say what kinds of personal data were involved. For Prudential, RTHK reported that those details were still being checked. That means nobody outside the companies, including us, can say today who was affected or what was taken, and it would be a mistake to guess. We have not tried to.
    </p>
    <p>
      It also means this post cannot tell you whether your own details were involved. Only your insurer can do that. Prudential said it was notifying affected customers, and FWD said it would notify affected customers.
    </p>

    <h2 id="four-things-you-can-do-today">Four things you can do today</h2>
    <p>
      These four steps are quick to do. They are worth doing whether or not you hear from your insurer.
    </p>
    <ol>
      <li>
        <strong>Check your account activity.</strong> Log in to your insurer's customer portal and look through recent activity: policy changes, changes to contact details, anything you do not recognise. If something looks wrong, contact the insurer using the phone number or address on its official website, not one given in an email, a text message or a call you did not start.
      </li>
      <li>
        <strong>Use a unique password.</strong> If your insurance portal shares a password with any other account, change the insurance one to a password you use nowhere else. A password manager makes this easy: it creates and remembers a different password for each account, so you only have to remember one.
      </li>
      <li>
        <strong>Turn on two-factor sign-in.</strong> Where your insurer or any other service offers it, switch on two-factor sign-in, which asks for a second proof of identity, such as a code sent to your phone. Then a stolen password on its own is not enough to open your account.
      </li>
      <li>
        <strong>Take Prudential's own advice.</strong> RTHK reported that Prudential urged customers to stay vigilant against suspicious calls, emails and messages. That is sensible for customers of any company: treat any unexpected call, email or message with caution, and check it through your insurer's official channels before you reply.
      </li>
    </ol>

    <h2 id="see-more-about-you">If you want to see more of what is out there about you</h2>
    <p>
      MyPrivacyTOOL shows you what the internet can find out about you, and guides you through opting out of what you don't want shared. You can{" "}
      <Link to={blogCtaHref(SLUG)}>run the free scan</Link>.
    </p>

    <h2 id="the-bottom-line">The bottom line</h2>
    <p>
      The facts RTHK reported are limited. Two insurers reported data breaches, both described unauthorised access, and both said they were responding. Beyond that, the details are not yet public. Until they are, the sensible response is not alarm but a few quiet minutes: check your account, use a unique password, switch on two-factor sign-in, and take the vigilance advice seriously.
    </p>

    <p>
      <em>
        Source: RTHK, "Insurers Prudential, FWD report data breaches", 29 November 2026,{" "}
        <a href="https://news.rthk.hk/rthk/en/component/k2/1879662-20261129.htm" rel="noopener noreferrer" target="_blank">
          news.rthk.hk
        </a>
        .
      </em>
    </p>
    <p>
      <em>
        This post is for general information only. For specific advice about your policy or account, contact Prudential or FWD Hong Kong directly using the official contact details on their websites.
      </em>
    </p>
  </>
);

export default Content;
