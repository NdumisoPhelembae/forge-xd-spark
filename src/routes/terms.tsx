import { Link, createFileRoute } from "@tanstack/react-router";
import { LegalPage, type LegalSection } from "../components/LegalPage";
import { breadcrumbSchema, canonicalLink, socialMeta } from "../lib/site";

const PATH = "/terms";
const TITLE = "Terms of Service | ForgeXD";
const DESCRIPTION =
  "The terms for using forgexd.studio, the free on page SEO audit tool, the ForgeXD SEO Audit app and ForgeXD SEO Intelligence, including plans, billing, fair use and cancellation.";

/** Who Google Play lists as the developer of the ForgeXD SEO Audit app. */
const APP_PUBLISHER = "GhostTraders (Pty) Ltd";

export const Route = createFileRoute("/terms")({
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
          { name: "Terms", path: PATH },
        ]),
      },
    ],
  }),
  component: Terms,
});

const link = "text-foreground underline underline-offset-4 hover:text-brand-orange";

const SECTIONS: LegalSection[] = [
  {
    id: "agreement",
    title: "Agreement",
    body: (
      <>
        <p>
          These terms apply when you use forgexd.studio, the free on page SEO audit tool, its
          embeddable widget, the ForgeXD SEO Audit app and ForgeXD SEO Intelligence (together, the
          &ldquo;services&rdquo;). ForgeXD (&ldquo;we&rdquo;, &ldquo;us&rdquo;) provides the
          services from South Africa.
        </p>
        <p>
          By using the services or creating an account, you agree to these terms and to our{" "}
          <Link to="/privacy-policy" className={link}>
            privacy policy
          </Link>
          . If you use the services for a business, you confirm you can accept these terms on its
          behalf. You must be at least 18.
        </p>
      </>
    ),
  },
  {
    id: "accounts",
    title: "Your account",
    body: (
      <>
        <p>
          ForgeXD SEO Intelligence needs an account, including on the Free plan. Keep your sign in
          details private and tell us straight away if you think someone else has used your account.
          You are responsible for what happens under it, including by team members you invite.
        </p>
        <p>
          Only connect websites and Search Console properties you own or are authorised to manage.
          Agency plans may add client websites, as long as each client has given permission.
        </p>
      </>
    ),
  },
  {
    id: "plans",
    title: "Plans and usage limits",
    body: (
      <>
        <p>
          Each plan includes specific features and limits, such as the number of websites, GEO
          checks, crawled pages, tracked competitor keywords, refresh frequency, seats and report
          history. The current limits are shown on the{" "}
          <Link to="/seo-intelligence" className={link}>
            SEO Intelligence page
          </Link>{" "}
          and in your account.
        </p>
        <p>
          Limits are counted on our servers. When you reach a limit, that feature pauses until your
          next billing period or until you upgrade or buy an add on pack. Clearing your browser,
          changing device or opening extra free accounts to get around limits is not allowed.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "AI features and credits",
    body: (
      <>
        <p>
          Some features use AI to analyse your data and write results for you, such as a new title
          and meta description for a keyword, answers to &ldquo;Ask about this&rdquo;, and checks of
          how AI assistants answer questions about your business. Some reports also use AI in the
          background to make their results more accurate.
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            Paid plans include a monthly allowance of AI credits, shown in your account. It resets
            on the 1st of each month and does not carry over.
          </li>
          <li>
            Top ups are optional add ons, not part of your subscription. A top up is charged to your
            card straight away on its own invoice, and its credits are added only once the payment
            succeeds.
          </li>
          <li>
            Top up credits never expire. They stay on your account even if you cancel or move to the
            Free plan, and can be used whenever your plan includes AI features.
          </li>
          <li>
            AI can be wrong. Check what it writes before you publish it: you are responsible for
            what goes on your website.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "billing",
    title: "Billing, renewals and cancellation",
    body: (
      <>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            Paid plans are billed in US dollars, monthly or yearly, in advance, through our payment
            providers. Prices exclude VAT and other taxes, which are added where the law requires.
          </li>
          <li>
            Subscriptions renew automatically at the end of each billing period until you cancel.
          </li>
          <li>
            You can cancel at any time in your account. Your plan stays active until the end of the
            period you paid for, then moves to the Free plan.
          </li>
          <li>
            Upgrades take effect straight away, and you pay the difference for the rest of the
            current period. Downgrades take effect at the next renewal.
          </li>
          <li>
            If you are not happy with a payment, email{" "}
            <a href="mailto:hello@forgexd.studio" className={link}>
              hello@forgexd.studio
            </a>{" "}
            within 30 days of it and we will refund it, usually within one working day. No forms and
            no questions you have to justify. A refunded plan payment ends that plan&rsquo;s paid
            features for the period refunded. A refunded top up removes the credits it added, or
            what is left of them. Consumer law may give you further rights, and those always apply.
          </li>
          <li>
            If you dispute a payment with your bank instead of asking us, top ups pause on your
            account until the dispute is settled.
          </li>
          <li>If a payment fails, we may pause paid features until it is settled.</li>
          <li>
            We may change prices. Existing subscribers get at least 30 days&rsquo; notice by email,
            and the new price applies from the next renewal after that.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>You must not:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Use the services to break any law or anyone else&rsquo;s rights.</li>
          <li>
            Scrape, resell or give others access to the services or their data, except clients on an
            Agency plan.
          </li>
          <li>
            Use the crawler or URL checks on websites you have no right to analyse, or in a way that
            harms them.
          </li>
          <li>Try to bypass usage limits, security or the credit link in the embeddable widget.</li>
          <li>Reverse engineer the services or interfere with how they run.</li>
          <li>Upload malicious code or content you have no right to share.</li>
        </ul>
        <p>
          We may suspend or close accounts that break these rules, and will tell you why unless the
          law or security prevents it.
        </p>
      </>
    ),
  },
  {
    id: "widget",
    title: "The embeddable widget",
    body: (
      <p>
        You may add the free on page SEO audit widget to your own website at no cost, as long as you
        keep the &ldquo;Powered by ForgeXD&rdquo; link from the embed code visible and followed. If
        that link is removed, hidden or changed, the widget stops working on that page.
      </p>
    ),
  },
  {
    id: "seo-audit-app",
    title: "The ForgeXD SEO Audit app",
    body: (
      <>
        <p>
          The ForgeXD SEO Audit app for Android is free, needs no account and has no ads or in app
          purchases. {APP_PUBLISHER} publishes it on Google Play for ForgeXD, and for the app
          &ldquo;we&rdquo; includes {APP_PUBLISHER}. Google Play&rsquo;s own terms also apply to how
          you download and update it.
        </p>
        <p>
          Only audit pages that are publicly available and that you are allowed to check. Do not use
          the app to send large numbers of requests to a website, to get around a site&rsquo;s
          limits, or to read pages you have no right to access. The app fetches pages from your own
          phone and internet connection, so any data costs are yours.
        </p>
        <p>
          The app gives you a score and a fix list for one page and one focus keyphrase, using the
          same checks as the website tool. It does not check backlinks, page speed, crawl errors or
          indexing. Section 13 applies: a high score is not a promise of rankings or traffic.
        </p>
        <p>
          We may update the app, change its features or stop offering it. You may stop using it at
          any time by removing it from your phone.
        </p>
      </>
    ),
  },
  {
    id: "your-data",
    title: "Your data",
    body: (
      <>
        <p>
          You keep ownership of your content, uploads and the data from your connected accounts. You
          give us permission to process it only to provide the services, as described in our privacy
          policy. Agency plans can export white label reports for their clients.
        </p>
        <p>
          You can export your reports while your plan allows it, and delete your account at any
          time.
        </p>
      </>
    ),
  },
  {
    id: "public-data",
    title: "Social listening and link data",
    body: (
      <p>
        Social listening and the links features gather publicly available information: posts,
        articles, reviews and forum threads that mention your brand, your competitors or your
        topics, and the links between websites. It comes from public sources and our data providers,
        so it can be incomplete or arrive late. Use it lawfully: do not use it to harass the people
        who wrote it or to send them marketing they did not ask for.
      </p>
    ),
  },
  {
    id: "our-ip",
    title: "Our methods and content",
    body: (
      <>
        <p>
          The services, software, design and the ForgeXD methods built into them (including the
          Visibility Gap Analysis, the CTR Optimization Process and the ForgeXD GEO Framework)
          belong to ForgeXD. You may use the reports the services produce for your own business and
          your clients, but you may not copy or resell the services themselves.
        </p>
        <p>
          You may not reverse engineer, decompile or disassemble the services; scrape them or use
          bots, scripts or AI systems to extract their methods, prompts, scoring, data or output in
          bulk; use them or anything taken from them to build, train or improve a competing product
          or AI model; or try to get around any limit or security measure. Breaking this ends your
          access at once, without a refund for the current period.
        </p>
      </>
    ),
  },
  {
    id: "third-parties",
    title: "Third party services",
    body: (
      <p>
        The services rely on other providers, including Google and the companies that supply our
        hosting, payments, search data and AI processing. Their terms apply to your use of their
        services, and we are not responsible for their availability or changes to the data they
        provide.
      </p>
    ),
  },
  {
    id: "no-guarantee",
    title: "No guarantee of results",
    body: (
      <p>
        Our reports and recommendations are based on the data available and our methods. Search
        engines decide rankings on their own, so we cannot guarantee any ranking, traffic, AI
        citation or revenue result. Use the recommendations with your own judgement.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes",
    body: (
      <p>
        We work to keep the services available, but they may sometimes be interrupted for
        maintenance or reasons outside our control. We may improve, change or remove features. If we
        remove a core feature of a paid plan, we will tell you and you may cancel with a refund for
        the unused part of your period.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Limitation of liability",
    body: (
      <>
        <p>
          The services are provided &ldquo;as is&rdquo;. To the extent the law allows, ForgeXD is
          not liable for indirect or consequential losses, such as lost profits, lost data or lost
          business, and our total liability for any claim is limited to what you paid us in the 12
          months before the claim.
        </p>
        <p>
          Nothing in these terms limits rights you have under consumer protection law that cannot be
          excluded.
        </p>
      </>
    ),
  },
  {
    id: "law",
    title: "Governing law",
    body: (
      <p>
        These terms are governed by the laws of the Republic of South Africa. Disputes go to the
        courts of South Africa, unless the consumer law of your country gives you the right to bring
        a claim where you live.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms. The date at the top shows the latest version. For material
        changes, account holders get at least 30 days&rsquo; notice by email. Continuing to use the
        services after a change means you accept it.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        Questions about these terms? Email{" "}
        <a href="mailto:hello@forgexd.studio" className={link}>
          hello@forgexd.studio
        </a>{" "}
        or use our{" "}
        <Link to="/contact" className={link}>
          contact page
        </Link>
        .
      </p>
    ),
  },
];

function Terms() {
  return (
    <LegalPage
      label="Terms of service"
      title="The terms for using ForgeXD"
      intro={
        <p>
          These terms cover forgexd.studio, the free on page SEO audit tool, the ForgeXD SEO Audit
          app and ForgeXD SEO Intelligence: what you can expect from us, what we expect from you,
          and how plans and billing work.
        </p>
      }
      updated="15 December 2026"
      sections={SECTIONS}
    />
  );
}
