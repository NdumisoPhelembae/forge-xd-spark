import { Link, createFileRoute } from "@tanstack/react-router";
import { LegalPage, type LegalSection } from "../components/LegalPage";
import { breadcrumbSchema, canonicalLink, socialMeta } from "../lib/site";

const PATH = "/privacy-policy";
const TITLE = "Privacy Policy | ForgeXD";
const DESCRIPTION =
  "How ForgeXD collects, uses and protects personal information across forgexd.studio, the free on page SEO audit tool, the ForgeXD SEO Audit app and ForgeXD SEO Intelligence.";

/** Who Google Play lists as the developer of the ForgeXD SEO Audit app. */
const APP_PUBLISHER = "GhostTraders (Pty) Ltd";

export const Route = createFileRoute("/privacy-policy")({
  head: () => ({
    links: [canonicalLink(PATH)],
    meta: [
      ...socialMeta(PATH),
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      {
        "script:ld+json": breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Privacy policy", path: PATH },
        ]),
      },
    ],
  }),
  component: PrivacyPolicy,
});

const ext = (href: string, label: string) => (
  <a
    href={href}
    target="_blank"
    rel="noopener"
    className="text-foreground underline underline-offset-4 hover:text-brand-orange"
  >
    {label}
  </a>
);

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          ForgeXD is a digital strategy, design, development and growth studio based in Mpumalanga,
          South Africa. We run forgexd.studio, the free on page SEO audit tool, the ForgeXD SEO
          Audit app for Android and ForgeXD SEO Intelligence, our SEO analysis product. The app is
          published on Google Play by {APP_PUBLISHER} for ForgeXD, and for the app &ldquo;we&rdquo;
          includes {APP_PUBLISHER}. In this policy, &ldquo;ForgeXD&rdquo;, &ldquo;we&rdquo;,
          &ldquo;us&rdquo; and &ldquo;our&rdquo; mean ForgeXD.
        </p>
        <p>
          We are the responsible party for the personal information described here under South
          Africa&rsquo;s Protection of Personal Information Act (POPIA), and the controller for
          visitors covered by the EU and UK General Data Protection Regulation (GDPR). Our
          Information Officer is Ndumiso Khoza.
        </p>
      </>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <>
        <p>We only collect what we need for each service:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong className="text-foreground">Contact and newsletter forms:</strong> your name,
            email address, company and the message you send us.
          </li>
          <li>
            <strong className="text-foreground">Free on page SEO audit tool:</strong> nothing that
            identifies you. Pasted or uploaded content is analysed in your browser and never stored.
            When you audit a URL, our server fetches that public page once to read it and does not
            keep a copy.
          </li>
          <li>
            <strong className="text-foreground">Emailed audit reports:</strong> only if you ask us
            to email you a report from the free audit tool. We save the report (the score, the
            checks, your settings and the page address, which can include short quotes from your
            content such as headings) behind a private link and email you that link. We do not save
            your pasted or uploaded content itself. We use your email address only to send that one
            email and never for marketing. We do not keep the address as you typed it, only a
            scrambled form of it and of your IP address, to stop the feature being misused.
          </li>
          <li>
            <strong className="text-foreground">Feedback and suggestions:</strong> only if you send
            us a message with the feedback button in SEO Intelligence or after a free audit. We keep
            the type of message, what you wrote, the tool and page you sent it from and, if you add
            one, your email address so we can reply. In SEO Intelligence we link the message to your
            account instead of asking for an email. We use it only to reply to you and to improve
            our tools, never for marketing. We do not store your IP address with it.
          </li>
          <li>
            <strong className="text-foreground">ForgeXD SEO Audit app:</strong> no account and
            nothing that identifies you. Section 4 explains exactly what the app sends us.
          </li>
          <li>
            <strong className="text-foreground">ForgeXD SEO Intelligence accounts:</strong> your
            name, email address, password (stored only as a secure hash), the websites you add, your
            plan and your settings.
          </li>
          <li>
            <strong className="text-foreground">Google Search Console data</strong> for the websites
            you choose to connect. Section 6 explains exactly how we handle it.
          </li>
          <li>
            <strong className="text-foreground">Google Analytics data</strong> for the Analytics
            property you choose to connect, if you connect one. Section 6 covers this too.
          </li>
          <li>
            <strong className="text-foreground">Bing Webmaster Tools data</strong> for your sites,
            if you connect Bing. Section 7 covers this.
          </li>
          <li>
            <strong className="text-foreground">Social listening results:</strong> publicly
            available posts, articles, reviews and forum threads that mention your brand, your
            competitors or your topics, with their title, address, a short extract and the
            author&rsquo;s name as it was published.
          </li>
          <li>
            <strong className="text-foreground">Link data:</strong> publicly visible links to your
            website and to the competitors you track.
          </li>
          <li>
            <strong className="text-foreground">Files you upload</strong>, such as Search Console
            exports, and the reports we create from them.
          </li>
          <li>
            <strong className="text-foreground">Billing details:</strong> your plan, invoices and
            payment status. Payment details are handled by our payment processors. We never see or
            store your full card number.
          </li>
          <li>
            <strong className="text-foreground">Technical information:</strong> IP address, browser
            type, device information and pages visited, used for security, usage limits and
            analytics.
          </li>
          <li>
            <strong className="text-foreground">How you use SEO Intelligence:</strong> when you
            visit, which tools you open and what you do (such as adding a site, connecting Search
            Console, starting a site audit or sharing a report), linked to your account. With each
            visit we keep the device type, browser and operating system family, your time zone and
            your language. We do not keep your IP address or the full browser string with these
            records, and they never include your Search Console figures. We use them to see which
            features help people, where people get stuck, and to support you.
          </li>
          <li>
            <strong className="text-foreground">Sign ins to SEO Intelligence:</strong> the time,
            your IP address and your browser string each time you sign in, for security (such as
            spotting a sign in you do not recognise) and support.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "how-we-use",
    title: "How we use your information",
    body: (
      <>
        <p>We use personal information to:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Provide the services you ask for, including reports, audits and exports.</li>
          <li>
            Produce the AI analyses and drafts you ask for, and the AI checks built into some
            reports.
          </li>
          <li>
            Create and secure your account, and send the emails the service needs, such as sign in
            links and report notices.
          </li>
          <li>Process payments and manage subscriptions.</li>
          <li>Enforce fair usage limits on each plan and prevent abuse.</li>
          <li>Reply to your enquiries.</li>
          <li>
            Email you a saved audit report from the free audit tool, only when you ask for one.
          </li>
          <li>Send our newsletter, only if you subscribed. Every email has an unsubscribe link.</li>
          <li>
            Read the feedback and suggestions you send, reply when you ask us to, and decide what to
            fix and build next.
          </li>
          <li>Understand how the website and SEO Intelligence are used so we can improve them.</li>
          <li>Meet our legal, tax and accounting obligations.</li>
        </ul>
        <p>
          We process information because it is needed to provide a service you asked for, because
          you consented, because the law requires it, or because we have a legitimate interest in
          running a secure and reliable service that does not override your rights.
        </p>
      </>
    ),
  },
  {
    id: "seo-audit-app",
    title: "The ForgeXD SEO Audit app",
    body: (
      <>
        <p>
          The ForgeXD SEO Audit app for Android runs the free on page SEO audit on your phone. You
          do not need an account, and it has no ads or payments. {APP_PUBLISHER} publishes it on
          Google Play for ForgeXD.
        </p>
        <p>
          <strong className="text-foreground">Pages you audit:</strong> when you enter a web
          address, your phone fetches that public page directly and scores it on the phone. The page
          does not pass through ForgeXD and we do not receive the address, your focus keyphrase or
          the results. Your recent audits are saved only on your phone, and removing the app deletes
          them.
        </p>
        <p>
          <strong className="text-foreground">Anonymous usage counts:</strong> to see which parts of
          the app are used, the app sends forgexd.studio short records of what happens in it: the
          app opening, an audit being run or failing, a fix list shared, a PDF saved, a report
          emailed, the SEO Intelligence screen viewed and a forgexd.studio page opened. An audit
          record holds its content type, score and score band, how long the page took to load and to
          check, and why it failed if it did (for example, the page took too long), never the page
          address or keyphrase. Each record also carries a random app ID made on your phone when you
          first open the app, a random ID for that visit, the app version, Android version, time
          zone and language setting. We do not collect your name, email address, location, contacts,
          advertising ID or any hardware ID, and we do not store your IP address with these records.
          You can turn the counts off at any time on the app&rsquo;s About screen, which also
          deletes any not sent yet. Removing the app deletes its random app ID.
        </p>
        <p>
          <strong className="text-foreground">Crash reports:</strong> if the app hits an error or
          closes unexpectedly, it sends forgexd.studio a short report so we can fix it: the type of
          error, its message, where in the app&rsquo;s own code it happened, the screen that was
          open, the time, and the same random app ID, visit ID, app version and Android version as
          the usage counts. The app takes any web address, email address or long number out of the
          report before sending it, so it never holds the page you audited or anything you typed. We
          do not use a third party crash service. The same switch on the About screen turns crash
          reports off. Google Play may also give us its own crash and performance reports for the
          app, under Google&rsquo;s privacy policy.
        </p>
        <p>
          <strong className="text-foreground">Emailed reports:</strong> only if you tap Email me
          this report and enter your email address. The app then sends us the report&rsquo;s
          results, your settings and the page address, and we handle it exactly like an emailed
          report from the website tool, as section 2 describes.
        </p>
        <p>
          <strong className="text-foreground">Links:</strong> links to forgexd.studio open in your
          browser with tags that tell our website analytics the visit came from the app. The
          website&rsquo;s own cookies and analytics then apply.
        </p>
        <p>
          The app does not ask for access to your location, camera, microphone, contacts, photos or
          files, and we do not sell or share app data with anyone for advertising.
        </p>
      </>
    ),
  },
  {
    id: "delete-app-data",
    title: "Delete your app data",
    body: (
      <>
        <p>
          This section is for the ForgeXD SEO Audit app, listed on Google Play as SEO Checker: On
          Page Audit by {APP_PUBLISHER}. The app has no accounts, so most of its data never leaves
          your phone.
        </p>
        <p>
          <strong className="text-foreground">How to delete your data:</strong>
        </p>
        <ol className="list-decimal space-y-2 pl-6">
          <li>
            To delete an emailed report, email{" "}
            <a
              href="mailto:hello@forgexd.studio"
              className="text-foreground underline underline-offset-4 hover:text-brand-orange"
            >
              hello@forgexd.studio
            </a>{" "}
            or use our{" "}
            <Link
              to="/contact"
              className="text-foreground underline underline-offset-4 hover:text-brand-orange"
            >
              contact page
            </Link>
            . Say it is about the ForgeXD SEO Audit app and include the report&rsquo;s link. We
            delete it and reply within 30 days.
          </li>
          <li>
            To delete everything the app keeps on your phone, remove the app. This deletes your
            recent audits and the random app ID.
          </li>
          <li>
            To stop the anonymous usage counts and crash reports, turn them off on the app&rsquo;s
            About screen. This also deletes any not sent yet.
          </li>
        </ol>
        <p>
          <strong className="text-foreground">What is deleted and what is kept:</strong>
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Recent audits: kept only on your phone and deleted when you remove the app.</li>
          <li>
            Emailed reports: deleted when you ask. Otherwise kept for 12 months, then deleted. The
            scrambled email and IP address kept with them are cleared after 30 days.
          </li>
          <li>
            Usage counts already sent: tied only to a random app ID, so we cannot find yours on
            request. They are kept for 13 months, then deleted.
          </li>
          <li>
            Crash reports already sent: also tied only to a random app ID. They are kept for 90
            days, then deleted.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "google-user-data",
    title: "Google user data",
    body: (
      <>
        <p>
          ForgeXD SEO Intelligence lets you connect Google Search Console and, separately and only
          if you choose to, Google Analytics. Each is asked for on its own Google screen, where you
          choose which access to grant. We request read only access to Search Console (the{" "}
          <code className="text-foreground">webmasters.readonly</code> permission), read only access
          to Google Analytics (the <code className="text-foreground">analytics.readonly</code>{" "}
          permission), and your basic Google profile (name, email address and profile picture) to
          identify your account.
        </p>
        <p>
          <strong className="text-foreground">What we access:</strong> the list of Search Console
          properties you have access to, and search performance data for the properties you connect,
          such as queries, pages, clicks, impressions, click through rate and average position. If
          you connect Google Analytics: the list of Analytics accounts and properties you have
          access to, and, for the one property you choose, visit counts, engaged visits and key
          events (conversions) by landing page and by traffic source. We do not read data about
          individual visitors.
        </p>
        <p>
          <strong className="text-foreground">How we use it:</strong> only to provide the features
          you see in ForgeXD SEO Intelligence, such as the Visibility Gap report, the CTR
          Optimization log, the cannibalisation finder, and the AI visits and Landing pages views,
          which show visits from AI assistants and organic search per page next to your Search
          Console data. We never change anything in your Search Console or Google Analytics account.
        </p>
        <p>
          <strong className="text-foreground">AI processing:</strong> some features use an AI
          service to analyse this data for you, for example to draft a new title and meta
          description or to explain a report. Only the data that feature needs is sent. The AI
          service processes it only to return the result to you, under terms that do not allow it to
          use the data to train its models.
        </p>
        <p>
          <strong className="text-foreground">What we never do:</strong> we do not sell Google user
          data, use it for advertising, transfer it to data brokers, or use it to train artificial
          intelligence or machine learning models. People at ForgeXD do not read it, except with
          your permission to help with a support request, when needed for security, or when the law
          requires it. You give that permission with &ldquo;Let ForgeXD see my Search Console
          numbers&rdquo; in the Search Console panel, and you can take it back there at any time.
          Without it, our admin sees only totals across all connected sites together.
        </p>
        <p>
          <strong className="text-foreground">How we store and protect it:</strong> on our servers,
          encrypted in transit, with access tokens stored encrypted. While your site stays connected
          we keep its Search Console data for up to 36 months, so your history can go back further
          than the 16 months Google keeps, and the latest Google Analytics report.
        </p>
        <p>
          <strong className="text-foreground">How to remove access:</strong> disconnect Search
          Console or Google Analytics in the app, or remove ForgeXD SEO Intelligence from your{" "}
          {ext("https://myaccount.google.com/permissions", "Google account permissions")}.
          Disconnecting in the app stops new data being collected and keeps what is already saved,
          so your history carries on if you reconnect; you can delete the saved data in the app at
          any time. If Google stops giving us access without you disconnecting in the app, for
          example because you removed it in your Google account, we email you and delete the saved
          Search Console data 30 days later unless you reconnect. When your account is closed, its
          stored Google data is deleted with it.
        </p>
        <p>
          ForgeXD SEO Intelligence&rsquo;s use and transfer to any other app of information received
          from Google APIs will adhere to the{" "}
          {ext(
            "https://developers.google.com/terms/api-services-user-data-policy",
            "Google API Services User Data Policy",
          )}
          , including the Limited Use requirements.
        </p>
      </>
    ),
  },
  {
    id: "bing-data",
    title: "Bing Webmaster Tools data",
    body: (
      <>
        <p>
          If you choose to connect Bing Webmaster Tools, we ask Bing for read only access. We read
          the list of sites verified in your Bing account, to match them to your sites in ForgeXD,
          and for those sites your clicks and impressions by day and your top searches and pages by
          week. Only if you separately allow it, we can also send Bing the addresses of your own
          pages that Bing has not shown yet, and only when you click to send them. We never change
          anything else in your Bing account.
        </p>
        <p>
          We use this data only to show your Bing results beside your Google results in your
          dashboard and reports. It is kept separate from your Google data and is never sold or used
          for advertising.
        </p>
        <p>
          <strong className="text-foreground">How to remove access:</strong> disconnect Bing in the
          app, or remove ForgeXD SEO Intelligence from the API Access settings in Bing Webmaster
          Tools. When you disconnect in the app, we delete the stored Bing data straight away.
        </p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Who we share information with",
    body: (
      <>
        <p>
          We do not sell personal information. We share it only with service providers who help us
          run ForgeXD, under contracts that require them to protect it:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong className="text-foreground">Hosting providers</strong> that run our website,
            servers and database.
          </li>
          <li>
            <strong className="text-foreground">Payment processors</strong> that handle card and
            other payments.
          </li>
          <li>
            <strong className="text-foreground">Search data providers</strong> that supply ranking,
            keyword, social listening and link data. We send them keywords, brand names, website
            addresses and countries only, never your personal details.
          </li>
          <li>
            <strong className="text-foreground">AI service providers</strong> that analyse data to
            produce the AI features you use, under terms that do not allow them to use it to train
            their models.
          </li>
          <li>
            <strong className="text-foreground">Google</strong>, when you connect Search Console or
            Google Analytics, and for page speed data about public pages.
          </li>
          <li>
            <strong className="text-foreground">Analytics and email providers</strong> that help us
            understand how the website is used and send account emails and our newsletter.
          </li>
          <li>
            <strong className="text-foreground">tawk.to</strong>, which runs the live chat on our
            public website pages. If you start a chat, it receives what you type, any name or email
            you give, and visit details such as the page you are on, your browser and your IP
            address.
          </li>
        </ul>
        <p>
          We may also disclose information when the law requires it, to protect our rights or users,
          or as part of a sale or restructuring of the business, in which case this policy continues
          to apply.
        </p>
      </>
    ),
  },
  {
    id: "transfers",
    title: "International transfers",
    body: (
      <p>
        Some of our providers store or process information outside South Africa, including in the
        United States and Europe. When that happens, we rely on providers that offer protection
        comparable to POPIA and the GDPR, such as standard contractual clauses.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep information",
    body: (
      <ul className="list-disc space-y-2 pl-6">
        <li>
          Account information: while your account is open, then deleted within 30 days of closing
          it.
        </li>
        <li>
          Search Console data and the reports built from it: up to 36 months. After you disconnect,
          it stays until you delete it in the app or close your account, or for 30 days if Google
          stopped giving us access without you disconnecting. Google Analytics data: the latest
          report only, deleted when you disconnect Analytics or 30 days after Google stops giving us
          access.
        </li>
        <li>Usage limit records (such as a scrambled form of your IP address): 30 days.</li>
        <li>
          SEO Intelligence usage records (visits, tools opened and actions): 13 months, then
          deleted, or with your account when it is closed.
        </li>
        <li>SEO Intelligence sign in records (time, IP address and browser): 12 months.</li>
        <li>
          ForgeXD SEO Audit app usage counts: 13 months, then deleted. Because they are tied only to
          a random app ID, we cannot link them to you or find yours on request.
        </li>
        <li>ForgeXD SEO Audit app crash reports: 90 days, then deleted.</li>
        <li>
          Emailed free audit reports: 12 months, then deleted. The scrambled email and IP address
          kept with them are cleared after 30 days. To delete a report sooner, contact us with its
          link.
        </li>
        <li>Billing records: as long as tax law requires, usually five years.</li>
        <li>
          Contact form messages: up to two years, unless they become part of a client project.
        </li>
        <li>
          Feedback and suggestions: up to two years, then deleted. Closing your SEO Intelligence
          account removes the link to your account. To delete a message sooner, contact us.
        </li>
        <li>Newsletter subscriptions: until you unsubscribe.</li>
      </ul>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and usage limits",
    body: (
      <>
        <p>
          We use essential cookies to keep you signed in and to protect forms from abuse. With your
          agreement where the law requires it, we use an analytics service to understand how
          visitors use the website. The live chat on our public website pages sets its own cookies
          so a conversation carries on as you move between pages. You can block or delete cookies in
          your browser settings.
        </p>
        <p>
          To apply the free plan&rsquo;s monthly limits fairly, we record a scrambled (hashed)
          version of your IP address together with basic device information. The original IP address
          is not stored, and these records are deleted after 30 days.
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        We protect information with encrypted connections (HTTPS), hashed passwords, encrypted
        access tokens, access controls and regular backups. No system is perfectly secure, but if a
        breach ever affects your personal information, we will tell you and the relevant regulator
        as the law requires.
      </p>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: (
      <>
        <p>Depending on where you live, you can ask us to:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Confirm whether we hold your personal information and give you a copy.</li>
          <li>Correct or update it.</li>
          <li>Delete it.</li>
          <li>Restrict or object to how we use it, including for marketing.</li>
          <li>Give it to you in a portable format.</li>
          <li>Withdraw consent you gave earlier.</li>
        </ul>
        <p>
          To make a request, email{" "}
          <a
            href="mailto:hello@forgexd.studio"
            className="text-foreground underline underline-offset-4 hover:text-brand-orange"
          >
            hello@forgexd.studio
          </a>{" "}
          or use our{" "}
          <Link
            to="/contact"
            className="text-foreground underline underline-offset-4 hover:text-brand-orange"
          >
            contact page
          </Link>
          . We reply within 30 days. You can also complain to the Information Regulator of South
          Africa ({ext("https://inforegulator.org.za", "inforegulator.org.za")}) or the data
          protection authority where you live.
        </p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        Our services are for businesses and are not aimed at anyone under 18. We do not knowingly
        collect personal information from children.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We may update this policy as our services change. The date at the top shows the latest
        version. If a change materially affects how we use your information, we will tell account
        holders by email before it takes effect.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        For any question about this policy or your personal information, contact our Information
        Officer, Ndumiso Khoza, at{" "}
        <a
          href="mailto:hello@forgexd.studio"
          className="text-foreground underline underline-offset-4 hover:text-brand-orange"
        >
          hello@forgexd.studio
        </a>{" "}
        or through our{" "}
        <Link
          to="/contact"
          className="text-foreground underline underline-offset-4 hover:text-brand-orange"
        >
          contact page
        </Link>
        .
      </p>
    ),
  },
];

function PrivacyPolicy() {
  return (
    <LegalPage
      label="Privacy policy"
      title="How we handle your information"
      intro={
        <p>
          This policy explains what personal information ForgeXD collects across forgexd.studio, the
          free on page SEO audit tool, the ForgeXD SEO Audit app and ForgeXD SEO Intelligence, why
          we collect it, and the choices you have.
        </p>
      }
      updated="18 December 2026"
      sections={SECTIONS}
    />
  );
}
