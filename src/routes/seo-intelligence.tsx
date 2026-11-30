import { useState } from "react";
import { PLANS as PLAN_DATA, PLAN_FEATURES } from "../lib/plans";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowDown, Check } from "lucide-react";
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
const TITLE = "ForgeXD SEO Intelligence | Search Console Insights You Can Act On";
const DESCRIPTION =
  "ForgeXD SEO Intelligence turns your Search Console data into clear SEO priorities. See the clicks you are missing, fix what matters and track the results.";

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
        "script:ld+json": breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "SEO Intelligence", path: PATH },
        ]),
      },
    ],
  }),
  component: SeoIntelligencePage,
});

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
      "Citation Readiness score and Competitor Keyword Matrix",
    ],
  },
  {
    step: "03",
    title: "Optimise",
    copy: "Work through a prioritised list, log every change and see after 28 days whether clicks went up. What worked moves on; what did not comes back for a second round.",
    points: [
      "CTR Optimization log",
      "28 day before and after check",
      "Content gap tracker and calendar",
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
    name: "SEO Audit SOP",
    copy: "Sorts every technical issue into Critical, High or Medium and turns it into a four week fix plan.",
  },
  {
    name: "Topical Authority clusters",
    copy: "Checks that each offer has a connected cluster of supporting pages that all point to one page that converts.",
  },
  {
    name: "GEO Citation Readiness",
    copy: "Scores how ready your brand and pages are to be cited by AI search tools, across nine components.",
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

const FAQS = [
  {
    q: "What data does SEO Intelligence use?",
    a: "Your own Google Search Console data, either through a read only connection or an export you upload. Paid plans add a crawl of your site and competitor ranking data. We never change anything in your Search Console account.",
  },
  {
    q: "Is my Search Console data safe?",
    a: "Access is read only, stored securely and used only to produce your reports. We never sell it, use it for advertising or use it to train AI models. You can disconnect at any time, and the stored data is deleted within 30 days. Our privacy policy has the full details.",
  },
  {
    q: "How is this different from the free on-page SEO audit tool?",
    a: "The free tool checks one page's content before you publish it, with no account. SEO Intelligence looks at how your whole site actually performs in Google search over time, then helps you fix and track what matters most.",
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
    a: "SEO Intelligence opens in stages, starting with the Free plan. Join the early access list below and we will email you as soon as your plan is available.",
  },
];

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/** The price for the chosen billing period, with the other period underneath. */
function PlanPrice({ plan, period }: { plan: Plan; period: "month" | "year" }) {
  if (plan.monthly === null)
    return (
      <>
        <p className="mt-5 font-display text-4xl font-medium">Custom</p>
        <p className="mt-2 min-h-10 text-sm text-muted-foreground" />
      </>
    );
  if (!plan.monthly || !plan.yearly)
    return (
      <>
        <p className="mt-5 font-display text-4xl font-medium">$0</p>
        <p className="mt-2 min-h-10 text-sm text-muted-foreground">Free for as long as you like</p>
      </>
    );
  const saving = plan.monthly * 12 - plan.yearly;
  return period === "year" ? (
    <>
      <p className="mt-5 font-display text-4xl font-medium">
        {usd(plan.yearly)}
        <span className="text-base font-normal text-muted-foreground"> a year</span>
      </p>
      <p className="mt-2 min-h-10 text-sm text-muted-foreground">
        Works out at {usd(Math.round((plan.yearly / 12) * 100) / 100)} a month. You save{" "}
        {usd(saving)}.
      </p>
    </>
  ) : (
    <>
      <p className="mt-5 font-display text-4xl font-medium">
        {usd(plan.monthly)}
        <span className="text-base font-normal text-muted-foreground"> a month</span>
      </p>
      <p className="mt-2 min-h-10 text-sm text-muted-foreground">
        Or {usd(plan.yearly)} a year, two months free
      </p>
    </>
  );
}

function SeoIntelligencePage() {
  const [period, setPeriod] = useState<"month" | "year">("month");
  return (
    <main className="overflow-hidden bg-background text-foreground">
      {/* Hero */}
      <section className="relative bg-brand-ink text-primary-foreground">
        <SiteHeader />
        <div className="relative z-10 mx-auto max-w-[1400px] px-5 pb-16 pt-14 md:px-10 md:pb-24 lg:px-16">
          <p className="mb-5 text-xs font-semibold uppercase text-brand-orange">ForgeXD</p>
          <h1 className="font-display text-5xl font-medium leading-[1.05] md:text-7xl">
            SEO Intelligence
          </h1>
          <p className="mt-6 text-sm font-bold uppercase text-primary-foreground/80 md:text-base">
            UNDERSTAND. ANALYSE. OPTIMISE.
          </p>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-primary-foreground/72">
            Turn website content into actionable SEO insights. Identify weaknesses, uncover
            optimisation opportunities and prioritise improvements that matter.
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <a
              href="#early-access"
              className="inline-flex items-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold transition-colors hover:bg-brand-ember"
            >
              Join early access <ArrowDown size={17} />
            </a>
            <a
              href="#plans"
              className="inline-flex items-center gap-3 border border-primary-foreground/30 px-6 py-4 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange"
            >
              See plans
            </a>
          </div>
        </div>
      </section>

      {/* Understand, Analyse, Optimise */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="mb-4 text-xs font-bold uppercase text-brand-orange">How it works</p>
          <h2 className="max-w-3xl font-display text-4xl font-medium leading-tight md:text-5xl">
            From search data to a clear list of what to fix next
          </h2>
          <div className="mt-14 grid gap-px border border-foreground/15 bg-foreground/15 lg:grid-cols-3">
            {STAGES.map((stage) => (
              <div key={stage.title} className="bg-background p-8 md:p-10">
                <p className="text-xs font-bold text-brand-orange">{stage.step}</p>
                <h3 className="mt-4 font-display text-3xl font-medium">{stage.title}</h3>
                <p className="mt-4 text-lg leading-8 text-muted-foreground">{stage.copy}</p>
                <ul className="mt-6 space-y-3">
                  {stage.points.map((point) => (
                    <li key={point} className="flex items-start gap-3 text-base">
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
      <section className="bg-muted/40 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto grid max-w-[1400px] gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div>
            <p className="mb-4 text-xs font-bold uppercase text-brand-orange">
              Built on our methods
            </p>
            <h2 className="font-display text-4xl font-medium leading-tight md:text-5xl">
              The same SEO process we run for clients
            </h2>
            <p className="mt-6 text-lg leading-8 text-muted-foreground">
              Every report in SEO Intelligence follows a ForgeXD method developed while growing our
              own websites through search. You get the reasoning behind each recommendation, not
              just a score.
            </p>
          </div>
          <div className="grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2">
            {METHODS.map((method) => (
              <div key={method.name} className="bg-background p-7">
                <h3 className="font-display text-xl font-medium">{method.name}</h3>
                <p className="mt-3 text-base leading-7 text-muted-foreground">{method.copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Plans */}
      <section id="plans" className="scroll-mt-8 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="mb-4 text-xs font-bold uppercase text-brand-orange">Plans</p>
          <h2 className="max-w-3xl font-display text-4xl font-medium leading-tight md:text-5xl">
            Start free. Upgrade when you are ready to fix.
          </h2>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
            <p className="max-w-2xl text-lg leading-8 text-muted-foreground">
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
                      className={`ml-2 text-xs font-bold uppercase ${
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
          <div className="mt-14 grid gap-6 md:grid-cols-2 xl:grid-cols-5">
            {PLANS.map((plan) => (
              <div
                key={plan.name}
                className={`flex flex-col border p-7 ${
                  plan.featured ? "border-brand-orange bg-card" : "border-foreground/15 bg-card"
                }`}
              >
                <p className="text-xs font-bold uppercase text-brand-orange">{plan.job}</p>
                <h3 className="mt-3 font-display text-2xl font-medium">{plan.name}</h3>
                <PlanPrice plan={plan} period={period} />
                <ul className="mt-6 flex-1 space-y-3">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3 text-base leading-6">
                      <Check size={18} className="mt-0.5 shrink-0 text-brand-orange" />
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-5 pb-20 md:px-10 md:pb-28 lg:px-16">
        <div className="mx-auto grid max-w-[1400px] gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div>
            <p className="mb-4 text-xs font-bold uppercase text-brand-orange">Questions</p>
            <h2 className="font-display text-4xl font-medium leading-tight md:text-5xl">
              Questions about SEO Intelligence
            </h2>
          </div>
          <div className="border-t border-foreground/20">
            {FAQS.map((item) => (
              <details key={item.q} className="group border-b border-foreground/20 py-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-lg md:text-xl">
                  {item.q}
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-foreground/25 text-brand-orange transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-4 max-w-2xl text-lg leading-8 text-muted-foreground">
                  {item.a}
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

      {/* Early access */}
      <section id="early-access" className="scroll-mt-8 px-5 pb-20 md:px-10 md:pb-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <NewsletterSignup
            title="Get early access to SEO Intelligence."
            copy="Be first to know when your plan opens, plus practical notes on strategy, design and growth from ForgeXD."
          />
        </div>
      </section>

      <footer className="bg-brand-ink px-5 py-10 text-sm text-primary-foreground/55 md:px-10 lg:px-16">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 ForgeXD</span>
          <FooterLinks />
        </div>
      </footer>
    </main>
  );
}
