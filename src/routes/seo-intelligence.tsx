import { useState } from "react";
import { PLANS as PLAN_DATA, PLAN_FEATURES } from "../lib/plans";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight, Check, ListOrdered, MousePointerClick, Timer } from "lucide-react";
import { FooterLinks } from "../components/FooterLinks";
import { NewsletterSignup } from "../components/NewsletterSignup";
import { SiteHeader } from "../components/SiteHeader";
import {
  absoluteUrl,
  breadcrumbSchema,
  canonicalLink,
  organizationSchema,
  socialMeta,
} from "../lib/site";

const PATH = "/seo-intelligence";
const TITLE = "Search Console SEO Tool | ForgeXD SEO Intelligence";
// Focus keyphrase: "Search Console SEO tool" (title, meta, intro, H2s). Chosen 30 November 2026.
const DESCRIPTION =
  "A Search Console SEO tool that shows the clicks your rankings miss, what to fix first and whether the fix worked. Start free, no card needed.";

export const Route = createFileRoute("/seo-intelligence")({
  head: () => ({
    links: [canonicalLink(PATH)],
    meta: [
      ...socialMeta(PATH),
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      {
        "script:ld+json": {
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: "ForgeXD SEO Intelligence",
          url: absoluteUrl(PATH),
          description: DESCRIPTION,
          applicationCategory: "BusinessApplication",
          operatingSystem: "Any web browser",
          offers: PLANS.filter((plan) => plan.monthly !== null).map((plan) => ({
            "@type": "Offer",
            name: plan.name,
            price: String(plan.monthly),
            priceCurrency: "USD",
          })),
          provider: { "@id": organizationSchema["@id"] },
        },
      },
      {
        "script:ld+json": {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQS.map((item) => ({
            "@type": "Question",
            name: item.q,
            acceptedAnswer: { "@type": "Answer", text: item.a },
          })),
        },
      },
      {
        "script:ld+json": breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "SEO Intelligence", path: PATH },
        ]),
      },
    ],
  }),
  component: SeoIntelligencePage,
});

/** What goes wrong, in the words a site owner would use. */
const PROBLEMS = [
  {
    icon: MousePointerClick,
    title: "You rank, but searchers scroll past",
    copy: "A top five position should earn a known share of clicks. When it does not, the title and description are usually why, and Search Console never tells you which keywords are affected.",
  },
  {
    icon: ListOrdered,
    title: "You do not know what to fix first",
    copy: "Exports, filters and spreadsheets take hours and still leave you guessing. SEO Intelligence ranks every issue by the clicks it costs you, biggest first.",
  },
  {
    icon: Timer,
    title: "You cannot tell if a change worked",
    copy: "Every rewrite is logged with the numbers before it, then checked 28 days later. You see what moved, and what needs a second try.",
  },
];

/** Who the plans are for, so each reader finds their starting point. */
const AUDIENCES = [
  {
    who: "Site owners and founders",
    plan: "Free and Starter",
    copy: "Connect one site and get a short list of what to fix, in plain language, without learning an SEO suite.",
  },
  {
    who: "Marketing teams",
    plan: "Pro",
    copy: "Up to 3 sites with site audits, content clusters, a content calendar and competitor tracking in one place.",
  },
  {
    who: "Agencies and freelancers",
    plan: "Agency",
    copy: "10 client sites, 3 team seats and PDF reports under your own brand. Add 3 sites or 250 keywords whenever you need them.",
  },
];

const STAGES = [
  {
    step: "01",
    title: "Understand",
    copy: "Connect Google Search Console or upload an export. See exactly where your rankings are not turning into clicks, with branded searches split out and every missed click shown as what it would cost in Google Ads.",
    points: ["Visibility Gap report", "Branded and non branded split", "Missed clicks as ad spend"],
  },
  {
    step: "02",
    title: "Analyse",
    copy: "Find what holds the site back: technical errors, pages competing for the same keyword, weak content clusters, pages AI search cannot cite, and where competitors outrank you.",
    points: [
      "Site audit and SEO Audit Action Memo",
      "Cannibalisation finder and cluster audit",
      "GEO page check and Competitor Keyword Matrix",
    ],
  },
  {
    step: "03",
    title: "Optimise",
    copy: "Work through a prioritised list, log every change and see after 28 days whether clicks went up. What worked moves on; what did not comes back for a second round.",
    points: [
      "CTR Optimization log",
      "28 day before and after check",
      "Social listening and the content calendar",
    ],
  },
];

const METHODS = [
  {
    name: "Visibility Gap Analysis",
    copy: "Compares each top five keyword's click through rate with what its position should earn, then ranks the gaps by clicks lost.",
  },
  {
    name: "CTR Optimization Process",
    copy: "Rewrites titles and meta descriptions to clear rules, logs every change and measures the result after 28 days.",
  },
  {
    name: "SEO Audit",
    copy: "Sorts every technical issue into Critical, High or Medium and turns it into a four week fix plan.",
  },
  {
    name: "Topical Authority clusters",
    copy: "Checks that each offer has a connected cluster of supporting pages that all point to one page that converts.",
  },
  {
    name: "GEO page check",
    copy: "Checks whether a page is easy for AI search tools to read and cite, and shows what to fix first.",
  },
  {
    name: "Competitor Keyword Matrix",
    copy: "Labels every tracked keyword Dominated, Untapped, Defend or Contest, with the move each one calls for.",
  },
];

type Plan = {
  name: string;
  job: string;
  monthly: number | null;
  yearly: number | null;
  features: string[];
  featured?: boolean;
};

const PLANS: Plan[] = [
  {
    name: "Free",
    job: "See the gap",
    monthly: PLAN_DATA.free.monthlyUsd,
    yearly: PLAN_DATA.free.yearlyUsd,
    features: PLAN_FEATURES.free,
  },
  {
    name: "Starter",
    job: "Fix the gap",
    monthly: PLAN_DATA.starter.monthlyUsd,
    yearly: PLAN_DATA.starter.yearlyUsd,
    features: PLAN_FEATURES.starter,
  },
  {
    name: "Pro",
    job: "Build authority",
    monthly: PLAN_DATA.pro.monthlyUsd,
    yearly: PLAN_DATA.pro.yearlyUsd,
    featured: true,
    features: PLAN_FEATURES.pro,
  },
  {
    name: "Agency",
    job: "Run it for clients",
    monthly: PLAN_DATA.agency.monthlyUsd,
    yearly: PLAN_DATA.agency.yearlyUsd,
    features: PLAN_FEATURES.agency,
  },
  {
    name: "Enterprise",
    job: "Custom",
    monthly: PLAN_DATA.enterprise.monthlyUsd,
    yearly: PLAN_DATA.enterprise.yearlyUsd,
    features: PLAN_FEATURES.enterprise,
  },
];

/**
 * What each plan card shows: who it is for and the five things that make the plan worth its
 * price, with AI credits on every paid plan. The full list is in COMPARE.
 */
const CARD: Record<
  "Free" | "Starter" | "Pro" | "Agency",
  { who: string; plus?: string; highlights: string[] }
> = {
  Free: {
    who: "For checking where your site loses clicks.",
    highlights: [
      "1 site, with your Search Console connected",
      "Visibility Gap every month",
      "Every Google update measured against your clicks",
      "Your Bing clicks next to Google",
      "Site audit of up to 100 pages",
    ],
  },
  Starter: {
    who: "For owners fixing one site every week.",
    plus: "Everything in Free, plus",
    highlights: [
      "Weekly Search Console refresh",
      "CTR rewrites with no monthly cap",
      "Cannibalisation finder",
      "AI answers and backlinks",
      "150 AI credits a month",
    ],
  },
  Pro: {
    who: "For growing brands and freelancers.",
    plus: "Everything in Starter, plus",
    highlights: [
      "Up to 3 sites",
      "Sales by channel: leads and revenue from search, AI and ads",
      "Competitor Keyword Matrix",
      "Social listening and reviews",
      "400 AI credits a month",
    ],
  },
  Agency: {
    who: "For agencies running client sites.",
    plus: "Everything in Pro, plus",
    highlights: [
      "10 sites, add more as you grow",
      "White label PDF reports",
      "500 competitor keywords",
      "3 team seats",
      "1,500 AI credits a month",
    ],
  },
};

/** Every feature by plan: Free, Starter, Pro, Agency, Enterprise. true = included, false = not included. */
type Cell = string | boolean;
const COMPARE: {
  group: string;
  rows: { feature: string; plans: [Cell, Cell, Cell, Cell, Cell] }[];
}[] = [
  {
    group: "Sites and data",
    rows: [
      { feature: "Sites", plans: ["1", "1", "Up to 3", "10, add 3 for $49 a month", "Custom"] },
      {
        feature: "Search Console refresh",
        plans: ["Monthly", "Weekly", "Weekly", "Weekly", "Weekly"],
      },
      {
        feature: "Report history",
        plans: ["Latest", "12 months", "12 months", "16 months", "Custom"],
      },
      {
        feature: "Google Analytics",
        plans: [
          "Landing pages and leads",
          "Landing pages, leads and AI assistant visits",
          "Landing pages, leads and AI assistant visits",
          "Landing pages, leads and AI assistant visits",
          "Landing pages, leads and AI assistant visits",
        ],
      },
      {
        feature: "Sales by channel: leads and revenue from search, AI and ads",
        plans: [false, false, true, true, true],
      },
      {
        feature: "All sites: every site on one screen",
        plans: [false, false, true, true, true],
      },
    ],
  },
  {
    group: "Search Console insights",
    rows: [
      { feature: "Visibility Gap", plans: ["Monthly", "Weekly", "Weekly", "Weekly", "Weekly"] },
      {
        feature: "Quick wins, pages losing clicks and rising searches",
        plans: ["Monthly", true, true, true, true],
      },
      {
        feature: "Every Google update measured against your clicks",
        plans: [true, true, true, true, true],
      },
      {
        feature: "Bing: clicks and positions next to Google, and pages missing from Bing",
        plans: [true, true, true, true, true],
      },
      {
        feature: "Content groups: clicks by section of your site, and pages losing clicks",
        plans: [true, true, true, true, true],
      },
      {
        feature: "Google Ads cost per click",
        plans: [
          false,
          "Top 10 keywords to fix",
          "Top 10 to fix, plus your top 100 searches",
          "Top 10 to fix, plus your top 100 searches",
          "Top 10 to fix, plus your top 100 searches",
        ],
      },
      {
        feature: "Cannibalisation finder that reads search intent",
        plans: [false, true, true, true, true],
      },
      {
        feature: "CTR Optimization rewrites, measured after 28 days",
        plans: [
          "2 a month",
          "No monthly cap",
          "No monthly cap",
          "No monthly cap",
          "No monthly cap",
        ],
      },
      {
        feature: "Change tracking",
        plans: [
          false,
          "Top 10 pages",
          "Top 25 pages per site",
          "Top 25 pages per site",
          "Top 50 pages per site",
        ],
      },
    ],
  },
  {
    group: "AI search",
    rows: [
      {
        feature: "GEO page checks",
        plans: ["5 a month", "20 a month", "Unlimited", "Unlimited", "Unlimited"],
      },
      {
        feature: "GEO site scans",
        plans: ["1 a month", "4 a month", "No monthly cap", "No monthly cap", "No monthly cap"],
      },
      { feature: "Cluster audit", plans: [false, false, true, true, true] },
      {
        feature: "AI answers tracked weekly",
        plans: [
          false,
          "10 questions on ChatGPT and Gemini",
          "25 questions on ChatGPT, Gemini and Google AI Mode",
          "30 questions per site on ChatGPT, Gemini and Google AI Mode",
          "Custom",
        ],
      },
      {
        feature: "What AI knows about you: monthly check on ChatGPT, Claude and Gemini",
        plans: [false, false, true, true, true],
      },
      {
        feature: "AI on every tab: what the data means and what to do first",
        plans: [false, true, true, true, true],
      },
      {
        feature: "AI credits a month, with top-ups",
        plans: [false, "150", "400", "1,500 shared across your sites", "Custom"],
      },
    ],
  },
  {
    group: "Content and competitors",
    rows: [
      { feature: "Content briefs a month", plans: [false, "10", "30", "100", "Custom"] },
      {
        feature: "Backlinks: sites linking, new and lost, and broken pages other sites link to",
        plans: [false, true, true, true, true],
      },
      {
        feature: "Competitor link gap and your most linked pages",
        plans: [false, false, true, true, true],
      },
      {
        feature: "Competitor Keyword Matrix",
        plans: [
          false,
          false,
          "50 keywords, 3 competitors, up to 3 countries",
          "500 keywords, up to 150 per site, 3 competitors per site, up to 5 countries",
          "Custom",
        ],
      },
      { feature: "Competitor history", plans: [false, false, "12 months", "36 months", "Custom"] },
      {
        feature: "Social listening: brand, competitor and forum questions, weekly",
        plans: [false, false, "1 site", "5 sites", "Custom"],
      },
      {
        feature: "Reviews from Google, Trustpilot, Tripadvisor, the App Store and Google Play",
        plans: [false, false, true, true, true],
      },
      {
        feature: "Listening Log, gap shortlist and content calendar",
        plans: [false, false, true, true, true],
      },
    ],
  },
  {
    group: "Site audit",
    rows: [
      { feature: "Pages per crawl", plans: ["100", "500", "2,000", "5,000", "10,000"] },
      { feature: "Crawls a month", plans: ["1", "2", "4 per site", "4 per site", "Custom"] },
    ],
  },
  {
    group: "Reports and team",
    rows: [
      {
        feature: "Progress, This week, Since you joined and a monthly PDF report",
        plans: [true, true, true, true, true],
      },
      { feature: "PDF and CSV export", plans: [false, true, true, true, true] },
      {
        feature: "Client reports for 1, 3, 6 or 12 months",
        plans: [false, false, true, true, true],
      },
      { feature: "White label PDF reports", plans: [false, false, false, true, true] },
      { feature: "Team seats", plans: ["1", "1", "1", "3", "Custom"] },
      { feature: "Direct support from ForgeXD", plans: [false, false, false, false, true] },
    ],
  },
];

const FAQS = [
  {
    q: "What is a Search Console SEO tool?",
    a: "It reads the search data Google already collects about your site in Search Console and turns it into decisions. SEO Intelligence shows which keywords rank but miss clicks, what is holding the site back, and whether each fix worked.",
  },
  {
    q: "Do I need Google Search Console?",
    a: "Yes. Search Console is free from Google and shows how your site performs in search. Connect it in two clicks with your Google account, or upload an export if you prefer not to connect.",
  },
  {
    q: "Does SEO Intelligence change anything on my website?",
    a: "No. It only reads your Search Console data, your Google Analytics data if you connect it, and your public pages. You make the changes it recommends, and it measures the result.",
  },
  {
    q: "What data does SEO Intelligence use?",
    a: "Your own Google Search Console data, either through a read only connection or an export you upload, and a crawl of your public pages for the site audit. Paid plans can add Google Analytics (read only) and competitor ranking data. We never change anything in your Google accounts.",
  },
  {
    q: "Is my Search Console data safe?",
    a: "Access is read only, stored securely and used only to produce your reports. We never sell it, use it for advertising or use it to train AI models. You can disconnect at any time, and delete the stored data whenever you choose. Our privacy policy has the full details.",
  },
  {
    q: "How is this different from the free on page SEO audit tool?",
    a: "The free tool checks one page's content before you publish it, with no account. SEO Intelligence looks at how your whole site actually performs in Google search over time, then helps you fix and track what matters most.",
  },
  {
    q: "Can agencies use it for clients?",
    a: "Yes. The Agency plan covers 10 sites, 3 team seats and PDF reports with your agency's logo, name and colour. Add 3 more sites for $49 a month or 250 competitor keywords for $25 a month.",
  },
  {
    q: "Can ForgeXD do this for me?",
    a: "Yes. Alongside the software, ForgeXD works with a small number of businesses each quarter. Growth Roadmaps start from $750 and partnerships from $1,000 a month, all run on SEO Intelligence so you see the same data we work from. Apply from the Work with ForgeXD tab in the app, or talk to us first.",
  },
  {
    q: "Why do results take 28 days to measure?",
    a: "Google needs time to recrawl pages and show new titles to searchers at scale, and page speed data is a rolling 28 day average. Measuring earlier gives misleading numbers, so the tool waits.",
  },
  {
    q: "Can I cancel at any time?",
    a: "Yes. Your paid plan stays active until the end of the period you paid for, then moves to the Free plan. Yearly billing gives you two months free.",
  },
  {
    q: "When can I start?",
    a: "Now. Sign in with your Google account and you start on the Free plan, with no card needed. Upgrade from inside the app whenever you are ready.",
  },
];

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/** The price for the chosen billing period, with the other period underneath. */
function PlanPrice({ plan, period }: { plan: Plan; period: "month" | "year" }) {
  if (plan.monthly === null)
    return (
      <>
        <p className="mt-5 font-display text-4xl font-semibold">Custom</p>
        <p className="type-small mt-2 min-h-10 text-muted-foreground" />
      </>
    );
  if (!plan.monthly || !plan.yearly)
    return (
      <>
        <p className="mt-5 font-display text-4xl font-semibold">$0</p>
        <p className="type-small mt-2 min-h-10 text-muted-foreground">
          Free for as long as you like
        </p>
      </>
    );
  const saving = plan.monthly * 12 - plan.yearly;
  return period === "year" ? (
    <>
      <p className="mt-5 font-display text-4xl font-semibold">
        {usd(plan.yearly)}
        <span className="text-base font-normal text-muted-foreground"> a year</span>
      </p>
      <p className="type-small mt-2 min-h-10 text-muted-foreground">
        Works out at {usd(Math.round((plan.yearly / 12) * 100) / 100)} a month. You save{" "}
        {usd(saving)}.
      </p>
    </>
  ) : (
    <>
      <p className="mt-5 font-display text-4xl font-semibold">
        {usd(plan.monthly)}
        <span className="text-base font-normal text-muted-foreground"> a month</span>
      </p>
      <p className="type-small mt-2 min-h-10 text-muted-foreground">
        Or {usd(plan.yearly)} a year, two months free
      </p>
    </>
  );
}

/** An illustration of the Visibility Gap report, clearly marked as example data. */
function ExampleReport() {
  const rows = [
    { k: "seo audit checklist", pos: "2.4", ctr: "1.8%", exp: "15%", missed: 102 },
    { k: "how to improve ctr", pos: "3.1", ctr: "2.9%", exp: "11%", missed: 64 },
    { k: "meta description length", pos: "1.7", ctr: "9.6%", exp: "28%", missed: 41 },
  ];
  return (
    <figure
      aria-label="Example Visibility Gap report"
      className="relative border border-primary-foreground/15 bg-[#f7f5f0] p-5 text-foreground shadow-[0_24px_60px_-20px_rgba(0,0,0,0.55)] md:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow text-brand-orange">Visibility Gap report</p>
        <span className="border border-foreground/20 px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          Example data
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-px border border-foreground/15 bg-foreground/15">
        {[
          ["Missed clicks", "617", "a month"],
          ["Ad value", "$1,240", "a month"],
          ["To fix", "36", "keywords"],
        ].map(([label, value, unit]) => (
          <div key={label} className="bg-white p-3">
            <dt className="text-[11px] font-bold uppercase text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-display text-2xl font-medium leading-none md:text-3xl lg:text-2xl xl:text-3xl">
              {value}
            </dd>
            <dd className="mt-1 text-xs text-muted-foreground">{unit}</dd>
          </div>
        ))}
      </dl>
      <table className="mt-4 w-full text-left text-sm">
        <thead className="text-[11px] font-bold uppercase text-muted-foreground">
          <tr>
            <th className="py-2 font-bold">Keyword</th>
            <th className="py-2 pl-3 text-right font-bold">Pos.</th>
            <th className="py-2 pl-3 text-right font-bold">CTR</th>
            <th className="hidden py-2 pl-3 text-right font-bold sm:table-cell lg:hidden xl:table-cell">
              Expected
            </th>
            <th className="py-2 pl-3 text-right font-bold">Missed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.k} className="border-t border-foreground/10">
              <td className="py-2.5 pr-2">{r.k}</td>
              <td className="py-2.5 pl-3 text-right tabular-nums">{r.pos}</td>
              <td className="py-2.5 pl-3 text-right tabular-nums">{r.ctr}</td>
              <td className="hidden py-2.5 pl-3 text-right tabular-nums text-muted-foreground sm:table-cell lg:hidden xl:table-cell">
                {r.exp}
              </td>
              <td className="py-2.5 pl-3 text-right font-semibold tabular-nums">{r.missed}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-3 text-xs text-muted-foreground">
        Each keyword in your top five, compared with the clicks its position should earn.
      </figcaption>
    </figure>
  );
}

const primaryButton =
  "btn btn-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange";

function SeoIntelligencePage() {
  const [period, setPeriod] = useState<"month" | "year">("month");
  return (
    <main className="overflow-hidden bg-background text-foreground">
      {/* Hero */}
      <section className="relative bg-brand-ink text-primary-foreground">
        <SiteHeader />
        <div className="relative z-10 mx-auto grid max-w-[1400px] items-center gap-12 px-5 pb-16 pt-14 md:px-10 md:pb-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:px-16">
          <div>
            <p className="eyebrow normal-case mb-4 text-brand-orange">ForgeXD</p>
            <h1 className="type-h1">SEO Intelligence</h1>
            <p className="mt-6 text-sm font-bold uppercase text-primary-foreground/70 md:text-base">
              UNDERSTAND. ANALYSE. OPTIMISE.
            </p>
            <p className="type-lead mt-6 max-w-2xl text-primary-foreground/70">
              Turn website content into actionable SEO insights. Identify weaknesses, uncover
              optimisation opportunities and prioritise improvements that matter.
            </p>
            <p className="type-lead mt-4 max-w-2xl text-primary-foreground/70">
              A Search Console SEO tool for site owners, marketers and agencies: see which keywords
              lose clicks, what to fix first and whether each fix worked.
            </p>
            <div className="mt-10 flex flex-wrap gap-4">
              <a href="/app" className={primaryButton}>
                Start free <ArrowUpRight size={20} aria-hidden />
              </a>
              <a href="#plans" className="btn btn-secondary">
                See plans{" "}
                <span className="btn-icon">
                  <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
                </span>
              </a>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-primary-foreground/70">
              {[
                "Free plan, no card needed",
                "Read only access to Search Console",
                "Cancel any time",
              ].map((point) => (
                <li key={point} className="flex items-center gap-2">
                  <Check size={16} className="shrink-0 text-brand-orange" /> {point}
                </li>
              ))}
            </ul>
          </div>
          <ExampleReport />
        </div>
      </section>

      {/* The problem */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">Why it exists</p>
          <h2 className="type-h2">Ranking is not the same as being clicked</h2>
          <p className="type-lead mt-6 max-w-4xl text-muted-foreground">
            Search Console holds the answers, but not in a form that tells you what to do on Monday
            morning. These are the three gaps SEO Intelligence closes.
          </p>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {PROBLEMS.map(({ icon: Icon, title, copy }) => (
              <div key={title} className="border border-foreground/15 bg-card p-8">
                <Icon size={24} className="text-brand-orange" aria-hidden />
                <h3 className="type-h3 mt-5">{title}</h3>
                <p className="type-body mt-4 text-muted-foreground">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Understand, Analyse, Optimise */}
      <section className="bg-muted/40 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">How it works</p>
          <h2 className="type-h2">How the Search Console SEO tool turns data into a fix list</h2>
          <div className="mt-14 grid gap-px border border-foreground/15 bg-foreground/15 lg:grid-cols-3">
            {STAGES.map((stage) => (
              <div key={stage.title} className="bg-background p-8 md:p-10">
                <p className="text-xs font-bold text-brand-orange">{stage.step}</p>
                <h3 className="type-h3 mt-4">{stage.title}</h3>
                <p className="type-lead mt-4 text-muted-foreground">{stage.copy}</p>
                <ul className="mt-6 space-y-3">
                  {stage.points.map((point) => (
                    <li key={point} className="type-body flex items-start gap-3">
                      <Check size={18} className="mt-1 shrink-0 text-brand-orange" />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Methods */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto flex flex-col max-w-[1400px] gap-12">
          <div>
            <p className="eyebrow mb-4 text-brand-orange">Built on our methods</p>
            <h2 className="type-h2">The same SEO process we run for clients</h2>
            <p className="type-lead mt-6 text-muted-foreground">
              Every report in SEO Intelligence follows a ForgeXD method developed while growing our
              own websites through search. You get the reasoning behind each recommendation, not
              just a score.
            </p>
          </div>
          <div className="grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2">
            {METHODS.map((method) => (
              <div key={method.name} className="bg-background p-7">
                <h3 className="type-title">{method.name}</h3>
                <p className="type-body mt-3 text-muted-foreground">{method.copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Who it is for */}
      <section className="bg-muted/40 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">Who it is for</p>
          <h2 className="type-h2">
            One SEO tool, from your first site to your clients&apos; sites
          </h2>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {AUDIENCES.map((a) => (
              <div key={a.who} className="flex flex-col border border-foreground/15 bg-card p-8">
                <p className="eyebrow text-brand-orange">{a.plan}</p>
                <h3 className="type-h3 mt-3">{a.who}</h3>
                <p className="type-body mt-4 flex-1 text-muted-foreground">{a.copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Plans */}
      <section id="plans" className="scroll-mt-8 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">Plans</p>
          <h2 className="type-h2">Start free. Upgrade when you are ready to fix.</h2>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
            <p className="type-lead max-w-2xl text-muted-foreground">
              Prices in US dollars, excluding VAT. Pay monthly, or yearly and get two months free.
            </p>
            <div
              role="radiogroup"
              aria-label="Billing period"
              className="flex border border-foreground/20"
            >
              {(["month", "year"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={period === value}
                  onClick={() => setPeriod(value)}
                  className={`px-5 py-3 text-sm font-semibold transition-colors ${
                    period === value
                      ? "bg-brand-ink text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {value === "month" ? "Monthly" : "Yearly"}
                  {value === "year" && (
                    <span
                      className={`eyebrow ml-2 ${
                        period === "year" ? "text-brand-orange" : "text-brand-orange/80"
                      }`}
                    >
                      2 months free
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-14 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.filter((plan) => plan.monthly !== null).map((plan) => {
              const card = CARD[plan.name as keyof typeof CARD];
              return (
                <div
                  key={plan.name}
                  className={`flex flex-col border bg-card p-7 ${
                    plan.featured ? "border-brand-orange" : "border-foreground/15"
                  }`}
                >
                  <p className="eyebrow text-brand-orange">{plan.job}</p>
                  <h3 className="type-h3 mt-3">{plan.name}</h3>
                  <PlanPrice plan={plan} period={period} />
                  <p className="type-body mt-4 text-muted-foreground xl:min-h-[3.3em]">
                    {card.who}
                  </p>
                  <div className="mt-6 flex-1 border-t border-foreground/15 pt-6">
                    {card.plus && <p className="type-small mb-3 font-semibold">{card.plus}</p>}
                    <ul className="space-y-3">
                      {card.highlights.map((item) => (
                        <li key={item} className="type-body flex items-start gap-3">
                          <Check
                            size={18}
                            className="mt-1 shrink-0 text-brand-orange"
                            aria-hidden
                          />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <a href="/app" className="btn btn-secondary mt-8 self-start">
                    {plan.monthly === 0 ? "Start free" : `Start with ${plan.name}`}
                    <span className="btn-icon">
                      <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
                    </span>
                  </a>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex flex-col gap-6 border border-foreground/15 bg-card p-7 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="eyebrow text-brand-orange">Custom</p>
              <h3 className="type-h3 mt-3">Enterprise</h3>
              <p className="type-body mt-2 text-muted-foreground">
                More sites, keywords and seats than Agency, limits and terms set for your
                organisation, and direct support from ForgeXD.
              </p>
            </div>
            <Link to="/contact" className="btn btn-secondary shrink-0 self-start md:self-auto">
              Talk to us
              <span className="btn-icon">
                <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
              </span>
            </Link>
          </div>

          <div className="mt-6 flex flex-col gap-8 bg-brand-ink p-7 text-primary-foreground md:flex-row md:items-center md:justify-between md:p-10">
            <div className="max-w-3xl">
              <p className="eyebrow normal-case text-brand-orange">Work with ForgeXD</p>
              <h3 className="type-h3 mt-3">Rather have us run it with you?</h3>
              <p className="type-body mt-3 text-primary-foreground/75">
                Every partnership runs on SEO Intelligence, so you see the same data we work from.
                We plan the fixes, ship them with your team or for you, and report progress in
                clicks, leads and revenue. Limited places each quarter.
              </p>
              <p className="type-small mt-4 font-semibold">
                Growth Roadmaps from $750 · Partnerships from $1,000 a month
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-4">
              <a href="/app#work" className={primaryButton}>
                Apply to work with us <ArrowUpRight size={20} aria-hidden />
              </a>
              <Link
                to="/contact"
                className="type-small underline underline-offset-4 hover:text-brand-orange"
              >
                Talk to us first
              </Link>
            </div>
          </div>

          <details className="group mt-10 border-y border-foreground/20">
            <summary className="type-title flex cursor-pointer list-none items-center justify-between gap-6 py-6">
              Compare every feature
              <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-foreground/25 text-brand-orange transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="overflow-x-auto pb-8">
              <table className="w-full min-w-[960px] table-fixed border-collapse text-left">
                <thead>
                  <tr className="border-b border-foreground/20">
                    <th scope="col" className="type-small w-[30%] py-4 pr-6 font-semibold">
                      Feature
                    </th>
                    {PLANS.map((plan) => (
                      <th
                        key={plan.name}
                        scope="col"
                        className={`type-small px-4 py-4 font-semibold ${
                          plan.featured ? "text-brand-orange" : ""
                        }`}
                      >
                        {plan.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                {COMPARE.map(({ group, rows }) => (
                  <tbody key={group}>
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={6}
                        className="eyebrow pb-3 pt-8 text-brand-orange"
                      >
                        {group}
                      </th>
                    </tr>
                    {rows.map((row) => (
                      <tr key={row.feature} className="border-b border-foreground/10 align-top">
                        <th scope="row" className="type-small py-4 pr-6 font-normal">
                          {row.feature}
                        </th>
                        {row.plans.map((cell, i) => (
                          <td key={i} className="type-small px-4 py-4">
                            {cell === true ? (
                              <>
                                <Check size={18} className="text-brand-orange" aria-hidden />
                                <span className="sr-only">Included</span>
                              </>
                            ) : cell === false ? (
                              <>
                                <span className="text-muted-foreground" aria-hidden>
                                  –
                                </span>
                                <span className="sr-only">Not included</span>
                              </>
                            ) : (
                              cell
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </details>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-5 pb-20 md:px-10 md:pb-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-12">
            <p className="eyebrow mb-4 text-brand-orange">Questions</p>
            <h2 className="type-h2">Questions about SEO Intelligence</h2>
          </div>
          <div className="border-t border-foreground/20">
            {FAQS.map((item) => (
              <details key={item.q} className="group border-b border-foreground/20 py-6">
                <summary className="type-title flex cursor-pointer list-none items-center justify-between gap-6">
                  {item.q}
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-foreground/25 text-brand-orange transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="type-lead mt-4 max-w-2xl text-muted-foreground">
                  {item.a}
                  {item.q.startsWith("How is this different") && (
                    <>
                      {" "}
                      <Link
                        to="/tools/free-on-page-seo-audit-tool"
                        className="text-foreground underline underline-offset-4 hover:text-brand-orange"
                      >
                        Try the free on page SEO audit tool
                      </Link>
                      .
                    </>
                  )}
                  {item.q.startsWith("Is my") && (
                    <>
                      {" "}
                      <Link
                        to="/privacy-policy"
                        className="text-foreground underline underline-offset-4 hover:text-brand-orange"
                      >
                        Read the privacy policy
                      </Link>
                      .
                    </>
                  )}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="px-5 pb-20 md:px-10 md:pb-28 lg:px-16">
        <div className="mx-auto flex max-w-[1400px] flex-col items-start justify-between gap-8 border border-foreground/15 bg-card p-8 md:flex-row md:items-center md:p-12">
          <div className="max-w-4xl">
            <h2 className="type-h2-sm">Find the clicks your rankings are missing</h2>
            <p className="type-lead mt-4 text-muted-foreground">
              Sign in with Google, connect Search Console and see your first Visibility Gap report.
              Free plan, no card needed.
            </p>
          </div>
          <a href="/app" className={`${primaryButton} shrink-0`}>
            Start free <ArrowUpRight size={20} aria-hidden />
          </a>
        </div>
      </section>

      {/* Newsletter */}
      <section id="newsletter" className="scroll-mt-8 px-5 pb-20 md:px-10 md:pb-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <NewsletterSignup
            title="Ideas worth forging."
            copy="Product updates from SEO Intelligence, plus practical notes on strategy, design and growth from ForgeXD."
          />
        </div>
      </section>

      <footer className="bg-brand-ink px-5 py-10 text-sm text-primary-foreground/70 md:px-10 lg:px-16">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 ForgeXD</span>
          <FooterLinks />
        </div>
      </footer>
    </main>
  );
}
