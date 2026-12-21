import { useId, useRef, useState, type KeyboardEvent } from "react";
import { PLANS as PLAN_DATA, PLAN_FEATURES } from "../lib/plans";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bot,
  Check,
  Compass,
  DollarSign,
  Layers,
  MousePointerClick,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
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
const TITLE = "SEO Intelligence Platform for Search, AI & Growth | ForgeXD";
const DESCRIPTION =
  "The SEO intelligence platform for Google, Bing and AI search. Spot missed clicks, measure Google updates, track AI answers and prove SEO revenue. Start free.";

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

// ---------- Hero preview tabs ----------

type PreviewTabId = "gap" | "updates" | "ai" | "sales";

const PREVIEW_TABS: Array<{ id: PreviewTabId; label: string }> = [
  { id: "gap", label: "Missed clicks" },
  { id: "updates", label: "Google updates" },
  { id: "ai", label: "AI search" },
  { id: "sales", label: "Sales by channel" },
];

function HeroPreview() {
  const [active, setActive] = useState<PreviewTabId>("gap");
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function selectTab(index: number) {
    const next = PREVIEW_TABS[index];
    if (!next) return;
    setActive(next.id);
    const el = tabRefs.current[index];
    if (el) {
      el.focus();
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectTab((index + 1) % PREVIEW_TABS.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectTab((index - 1 + PREVIEW_TABS.length) % PREVIEW_TABS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectTab(PREVIEW_TABS.length - 1);
    }
  }

  return (
    <figure
      aria-label="Interactive example views of ForgeXD SEO Intelligence"
      className="relative border border-primary-foreground/15 bg-[#f7f5f0] text-foreground shadow-[0_24px_60px_-20px_rgba(0,0,0,0.55)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-foreground/15 bg-white px-4 pt-3 md:px-6">
        <div
          role="tablist"
          aria-label="Preview views"
          className="flex flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {PREVIEW_TABS.map((tab, index) => {
            const selected = active === tab.id;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                id={`${baseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(tab.id)}
                onKeyDown={(e) => onTabKeyDown(e, index)}
                className={`relative flex-none px-3 pb-3 pt-1 text-xs font-bold uppercase tracking-[0.06em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-orange ${
                  selected
                    ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-brand-orange after:content-['']"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="mb-2 border border-foreground/20 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
          Example data
        </span>
      </div>

      {/* Tab 1: Visibility Gap */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-gap`}
        hidden={active !== "gap"}
        tabIndex={active === "gap" ? 0 : undefined}
      >
        <div className="p-5 md:p-6">
          <dl className="grid grid-cols-3 gap-px border border-foreground/15 bg-foreground/15">
            {[
              ["Missed clicks", "617", "a month"],
              ["Ad value", "$1,240", "a month"],
              ["To fix", "36", "keywords"],
            ].map(([label, value, unit]) => (
              <div key={label} className="bg-white p-3">
                <dt className="text-[11px] font-bold uppercase text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-display text-xl font-semibold leading-none tabular-nums sm:text-2xl xl:text-3xl">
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
                <th className="py-2 pl-2 text-right font-bold">Pos.</th>
                <th className="py-2 pl-2 text-right font-bold">CTR</th>
                <th className="py-2 pl-2 text-right font-bold">Action</th>
                <th className="py-2 pl-2 text-right font-bold">Missed</th>
              </tr>
            </thead>
            <tbody>
              {[
                { k: "seo audit checklist", pos: "2.4", ctr: "1.8%", tag: "Rewrite", missed: 102 },
                {
                  k: "how to improve ctr",
                  pos: "2.1",
                  ctr: "2.4%",
                  tag: "AI Overview",
                  missed: 64,
                },
                {
                  k: "technical seo services",
                  pos: "1.7",
                  ctr: "9.6%",
                  tag: "Rewrite",
                  missed: 41,
                },
              ].map((r) => (
                <tr key={r.k} className="border-t border-foreground/10">
                  <td className="py-2.5 pr-2 font-medium">{r.k}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{r.pos}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{r.ctr}</td>
                  <td className="py-2.5 pl-2 text-right">
                    <span
                      className={`inline-block px-2 py-0.5 text-[11px] font-semibold ${
                        r.tag === "AI Overview"
                          ? "bg-brand-ink text-primary-foreground"
                          : "bg-brand-orange/15 text-brand-ember"
                      }`}
                    >
                      {r.tag}
                    </span>
                  </td>
                  <td className="py-2.5 pl-2 text-right font-semibold tabular-nums">{r.missed}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <figcaption className="mt-3 text-xs text-muted-foreground">
            Underperforming rankings priced in Google Ads cost per click, with AI Overview queries
            flagged so you never waste time rewriting titles that cannot win.
          </figcaption>
        </div>
      </div>

      {/* Tab 2: Google updates */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-updates`}
        hidden={active !== "updates"}
        tabIndex={active === "updates" ? 0 : undefined}
      >
        <div className="p-5 md:p-6">
          <dl className="grid grid-cols-3 gap-px border border-foreground/15 bg-foreground/15">
            {[
              ["Latest core", "+18%", "clicks after"],
              ["Impressions", "+24%", "28 days after"],
              ["Avg. position", "+1.4", "places gained"],
            ].map(([label, value, unit]) => (
              <div key={label} className="bg-white p-3">
                <dt className="text-[11px] font-bold uppercase text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-display text-xl font-semibold leading-none tabular-nums text-brand-olive sm:text-2xl xl:text-3xl">
                  {value}
                </dd>
                <dd className="mt-1 text-xs text-muted-foreground">{unit}</dd>
              </div>
            ))}
          </dl>
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-[11px] font-bold uppercase text-muted-foreground">
              <tr>
                <th className="py-2 font-bold">Google update</th>
                <th className="py-2 pl-2 text-right font-bold">Clicks</th>
                <th className="py-2 pl-2 text-right font-bold">Impr.</th>
                <th className="py-2 pl-2 text-right font-bold">Pos.</th>
              </tr>
            </thead>
            <tbody>
              {[
                { name: "Core update", clicks: "+18%", impr: "+24%", pos: "+1.4", up: true },
                { name: "Spam update", clicks: "-11%", impr: "-6%", pos: "-0.9", up: false },
                { name: "Core update (prior)", clicks: "+9%", impr: "+12%", pos: "+0.7", up: true },
              ].map((row) => (
                <tr key={row.name} className="border-t border-foreground/10">
                  <td className="py-2.5 pr-2 font-medium">{row.name}</td>
                  <td
                    className={`py-2.5 pl-2 text-right font-semibold tabular-nums ${
                      row.up ? "text-brand-olive" : "text-brand-ember"
                    }`}
                  >
                    {row.clicks}
                  </td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{row.impr}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{row.pos}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <figcaption className="mt-3 text-xs text-muted-foreground">
            Every official Google Core and Spam update measured directly against your clicks,
            impressions and average rankings, before and after rollout.
          </figcaption>
        </div>
      </div>

      {/* Tab 3: AI search */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-ai`}
        hidden={active !== "ai"}
        tabIndex={active === "ai" ? 0 : undefined}
      >
        <div className="p-5 md:p-6">
          <dl className="grid grid-cols-3 gap-px border border-foreground/15 bg-foreground/15">
            {[
              ["Cited answers", "14 / 25", "weekly checks"],
              ["GEO readiness", "78%", "pages ready"],
              ["AI visits", "+42%", "from Analytics"],
            ].map(([label, value, unit]) => (
              <div key={label} className="bg-white p-3">
                <dt className="text-[11px] font-bold uppercase text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-display text-xl font-semibold leading-none tabular-nums sm:text-2xl xl:text-3xl">
                  {value}
                </dd>
                <dd className="mt-1 text-xs text-muted-foreground">{unit}</dd>
              </div>
            ))}
          </dl>
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-[11px] font-bold uppercase text-muted-foreground">
              <tr>
                <th className="py-2 font-bold">AI engine</th>
                <th className="py-2 pl-2 text-right font-bold">Mentioned</th>
                <th className="py-2 pl-2 text-right font-bold">Cited</th>
                <th className="py-2 pl-2 text-right font-bold">Visits</th>
              </tr>
            </thead>
            <tbody>
              {[
                { engine: "ChatGPT", mentioned: "16 / 25", cited: "11 / 25", visits: "184" },
                {
                  engine: "Gemini & AI Mode",
                  mentioned: "18 / 25",
                  cited: "14 / 25",
                  visits: "96",
                },
                {
                  engine: "Perplexity & Claude",
                  mentioned: "12 / 25",
                  cited: "9 / 25",
                  visits: "63",
                },
              ].map((row) => (
                <tr key={row.engine} className="border-t border-foreground/10">
                  <td className="py-2.5 pr-2 font-medium">{row.engine}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{row.mentioned}</td>
                  <td className="py-2.5 pl-2 text-right font-semibold tabular-nums text-brand-olive">
                    {row.cited}
                  </td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{row.visits}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <figcaption className="mt-3 text-xs text-muted-foreground">
            Track weekly AI answers, monthly brand accuracy checks, page citation readiness and real
            AI assistant visits from Google Analytics.
          </figcaption>
        </div>
      </div>

      {/* Tab 4: Sales by channel */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-sales`}
        hidden={active !== "sales"}
        tabIndex={active === "sales" ? 0 : undefined}
      >
        <div className="p-5 md:p-6">
          <dl className="grid grid-cols-3 gap-px border border-foreground/15 bg-foreground/15">
            {[
              ["Search share", "54%", "of all leads"],
              ["Search CPL", "$14", "vs $46 on ads"],
              ["Ad equiv.", "$4,820", "free clicks / mo"],
            ].map(([label, value, unit]) => (
              <div key={label} className="bg-white p-3">
                <dt className="text-[11px] font-bold uppercase text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-display text-xl font-semibold leading-none tabular-nums sm:text-2xl xl:text-3xl">
                  {value}
                </dd>
                <dd className="mt-1 text-xs text-muted-foreground">{unit}</dd>
              </div>
            ))}
          </dl>
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-[11px] font-bold uppercase text-muted-foreground">
              <tr>
                <th className="py-2 font-bold">Channel</th>
                <th className="py-2 pl-2 text-right font-bold">Visits</th>
                <th className="py-2 pl-2 text-right font-bold">Leads</th>
                <th className="py-2 pl-2 text-right font-bold">Conv.</th>
              </tr>
            </thead>
            <tbody>
              {[
                { ch: "Google search", visits: "4,210", leads: "148", conv: "3.5%" },
                { ch: "Paid ads", visits: "2,180", leads: "61", conv: "2.8%" },
                { ch: "AI assistants", visits: "343", leads: "19", conv: "5.5%" },
              ].map((row) => (
                <tr key={row.ch} className="border-t border-foreground/10">
                  <td className="py-2.5 pr-2 font-medium">{row.ch}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{row.visits}</td>
                  <td className="py-2.5 pl-2 text-right font-semibold tabular-nums">{row.leads}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums text-brand-olive">
                    {row.conv}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <figcaption className="mt-3 text-xs text-muted-foreground">
            Compare organic search, AI assistants, Bing and paid ads in leads, conversion rate and
            revenue, with automatic Analytics tracking checks.
          </figcaption>
        </div>
      </div>
    </figure>
  );
}

// ---------- Differentiators ----------

const DIFFERENTIATORS = [
  {
    icon: DollarSign,
    title: "Real first party data, priced in real money",
    copy: "Built on your actual Google Search Console, Google Analytics and Bing Webmaster Tools data, never third party traffic guesses. Every gap is ranked by missed clicks, Google Ads cost and projected leads, with automatic tracking checks so broken Analytics never shows fake numbers.",
  },
  {
    icon: ShieldCheck,
    title: "A clear verdict on every fix",
    copy: "Most SEO tools suggest a rewrite and walk away. Every title and meta change here is logged and judged 28 days later with a clear verdict on whether it really worked, factoring in visitor quality from Analytics so seasonal swings never fool you.",
  },
  {
    icon: Sparkles,
    title: "Built for Google, Bing and AI search together",
    copy: "Flags keywords where Google AI Overviews take the click, checks whether your pages are structured to be cited, tracks weekly answers across ChatGPT, Gemini and Google AI Mode, and puts Bing rankings, crawl errors and URL submission right next to Google.",
  },
  {
    icon: Layers,
    title: "One clear platform instead of five subscriptions",
    copy: "Rankings, Google update impact, technical crawls, backlinks, competitor gaps, social listening, multi platform reviews, channel revenue and your own AI assistant work together in one workspace, starting from $19 a month.",
  },
];

// ---------- 5 Platform Pillars ----------

type PillarId = "search" | "updates" | "ai" | "market" | "revenue";

type Pillar = {
  id: PillarId;
  tab: string;
  eyebrow: string;
  headline: string;
  summary: string;
  icon: typeof MousePointerClick;
  items: Array<{ name: string; copy: string }>;
};

const PILLARS: Pillar[] = [
  {
    id: "search",
    tab: "Search & CTR",
    eyebrow: "01 · Search performance",
    headline: "Capture the clicks your rankings already earned across Google and Bing",
    summary:
      "Turn raw search impressions into a ranked fix list, test every rewrite properly, and stop pages on your own site from stealing each other's clicks.",
    icon: MousePointerClick,
    items: [
      {
        name: "Visibility Gap",
        copy: "Finds the high ranking keywords that are losing clicks, separates brand searches from growth terms, and prices missed clicks in Google Ads cost and leads.",
      },
      {
        name: "Closed loop CTR Optimization",
        copy: "Guides every title and meta rewrite, logs the change and delivers a clear verdict 28 days later on whether clicks and visitor quality really improved.",
      },
      {
        name: "Intent aware Cannibalisation",
        copy: "Separates true keyword competition from pages serving different search intents, so you only merge or refocus pages that genuinely compete.",
      },
      {
        name: "Bing next to Google",
        copy: "Compares Bing and Google rankings without mixing them, spots pages missing from Bing, submits up to 10 URLs at once and flags Bing crawl errors.",
      },
    ],
  },
  {
    id: "updates",
    tab: "Updates & Health",
    eyebrow: "02 · Ranking protection",
    headline: "Know the day a Google update, silent edit or decaying page costs you traffic",
    summary:
      "Stop guessing why clicks dropped last month. Every algorithm rollout, technical issue and on page edit is measured directly against your search numbers.",
    icon: Activity,
    items: [
      {
        name: "Google Core & Spam Update tracker",
        copy: "Measures every official Google Core and Spam update against your exact clicks, impressions and average ranking gained or lost, shaded right on your charts.",
      },
      {
        name: "16 month Content Decay heatmap",
        copy: "Groups pages by section and topic, shades 16 months of performance against each page's own peak and leads with a Refresh first list.",
      },
      {
        name: "Automatic Page Change monitoring",
        copy: "Watches your top pages weekly for title, meta, H1, canonical, noindex, word count or internal link changes and records the 14 day click impact.",
      },
      {
        name: "Technical Site Audit & Core Web Vitals",
        copy: "Crawls up to 5,000 pages per site (10,000 on Enterprise), pairs real user Core Web Vitals with lab data and sorts every error into a four week fix plan.",
      },
    ],
  },
  {
    id: "ai",
    tab: "AI Search & GEO",
    eyebrow: "03 · Generative search",
    headline: "See how AI engines read, describe, cite and send traffic to your brand",
    summary:
      "Traditional SEO tools stop at ten blue links. SEO Intelligence measures both search rankings and AI visibility side by side so you adapt as search shifts.",
    icon: Bot,
    items: [
      {
        name: "GEO page checks & site scans",
        copy: "Checks whether your pages have the clarity, structure, answers and signals AI search engines need to read and cite them.",
      },
      {
        name: "Weekly AI Answers tracking",
        copy: "Tracks your key buyer questions every week across ChatGPT, Gemini and Google AI Mode to show when you are mentioned and cited.",
      },
      {
        name: "What AI knows about you",
        copy: "Runs a monthly brand check across ChatGPT, Claude and Gemini to catch outdated facts, missing offers or weak positioning early.",
      },
      {
        name: "AI Overviews & AI assistant visits",
        copy: "Flags keywords covered by Google AI Overviews and reads real visits and landing pages from ChatGPT, Perplexity, Claude, Gemini and Copilot in Analytics.",
      },
    ],
  },
  {
    id: "market",
    tab: "Competitors & Market",
    eyebrow: "04 · Authority & demand",
    headline: "Outrank competitors with real backlink gaps, topical clusters and customer voice",
    summary:
      "Combine competitor search data with backlink intelligence and what your audience is actually complaining about in forums and reviews.",
    icon: Compass,
    items: [
      {
        name: "Competitor Keyword Matrix",
        copy: "Tracks up to three competitors across up to five countries with 36 months of history, labelling every keyword Dominated, Untapped, Defend or Contest.",
      },
      {
        name: "Backlinks & link gap",
        copy: "Shows referring sites, new and lost links, broken pages other websites still link to and domains linking to competitors but not to you.",
      },
      {
        name: "Topical Authority clusters & briefs",
        copy: "Audits whether supporting articles connect cleanly to your converting pages, then builds keyword briefs and a prioritised content calendar.",
      },
      {
        name: "Social listening & multi platform reviews",
        copy: "Tracks brand mentions, forum questions and reviews across Google, Trustpilot, Tripadvisor, the App Store and Google Play to feed fresh content angles.",
      },
    ],
  },
  {
    id: "revenue",
    tab: "Revenue & AI Workflow",
    eyebrow: "05 · Revenue & workflow",
    headline: "Measure SEO revenue against paid ads and work faster with AI on your own terms",
    summary:
      "Give founders, marketing leads and agency clients plain business numbers instead of jargon, and query your entire workspace in plain English.",
    icon: BarChart3,
    items: [
      {
        name: "Sales by channel (SEO vs Ads vs AI)",
        copy: "Shows visits, leads, conversion rate, cost per lead and revenue for Google search, Bing, AI assistants and paid ads, plus what search clicks would cost in ads.",
      },
      {
        name: "Since you joined & white label reports",
        copy: "Tracks real before and after progress since day one, manages every site from one All sites view and exports branded 1, 3, 6 or 12 month PDF reports.",
      },
      {
        name: "Built in AI Analyst on every tab",
        copy: "Explains what your data means in plain language and highlights what to do first, strictly grounded in your real numbers with zero invented figures.",
      },
      {
        name: "Connect your own AI assistant (MCP)",
        copy: "Link Claude or ChatGPT securely to your live SEO Intelligence account to ask what to fix this week or draft title and meta rewrites straight into the app.",
      },
    ],
  },
];

function PillarShowcase() {
  const [active, setActive] = useState<PillarId>("search");
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function selectTab(index: number) {
    const next = PILLARS[index];
    if (!next) return;
    setActive(next.id);
    const el = tabRefs.current[index];
    if (el) {
      el.focus();
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectTab((index + 1) % PILLARS.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectTab((index - 1 + PILLARS.length) % PILLARS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectTab(PILLARS.length - 1);
    }
  }

  return (
    <div className="mt-12">
      <div
        role="tablist"
        aria-label="Platform capabilities by pillar"
        className="flex overflow-x-auto border-b border-foreground/20 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {PILLARS.map((pillar, index) => {
          const selected = active === pillar.id;
          return (
            <button
              key={pillar.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              id={`${baseId}-pillar-${pillar.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(pillar.id)}
              onKeyDown={(e) => onTabKeyDown(e, index)}
              className={`relative flex-none px-5 py-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-orange md:text-base ${
                selected
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px] after:border-brand-orange after:content-['']"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {pillar.tab}
            </button>
          );
        })}
      </div>

      {PILLARS.map((pillar) => {
        const Icon = pillar.icon;
        const isCurrent = active === pillar.id;
        return (
          <div
            key={pillar.id}
            role="tabpanel"
            aria-labelledby={`${baseId}-pillar-${pillar.id}`}
            hidden={!isCurrent}
            tabIndex={isCurrent ? 0 : undefined}
          >
            <div className="mt-8 grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12">
              <div className="flex flex-col justify-between border border-foreground/15 bg-brand-ink p-8 text-primary-foreground md:p-10">
                <div>
                  <div className="flex items-center gap-3">
                    <Icon size={22} className="text-brand-orange" aria-hidden />
                    <p className="eyebrow text-brand-orange">{pillar.eyebrow}</p>
                  </div>
                  <h3 className="type-h3 mt-5">{pillar.headline}</h3>
                  <p className="type-body mt-4 text-primary-foreground/75">{pillar.summary}</p>
                </div>
                <div className="mt-8 pt-6 border-t border-primary-foreground/15">
                  <a href="/app" className={primaryButton}>
                    Start free <ArrowUpRight size={20} aria-hidden />
                  </a>
                </div>
              </div>
              <div className="grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2">
                {pillar.items.map((item) => (
                  <div key={item.name} className="bg-background p-6 md:p-7">
                    <h4 className="type-title">{item.name}</h4>
                    <p className="type-body mt-3 text-muted-foreground">{item.copy}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Workflow & Audiences ----------

const STAGES = [
  {
    step: "01",
    title: "Understand",
    copy: "Connect Google Search Console, Google Analytics and Bing in two clicks. See where your rankings lose clicks, how Google updates moved your traffic, and which channels drive real leads.",
    points: [
      "Missed clicks priced in real ad spend and leads",
      "Every Google Core and Spam update measured",
      "Google, Bing and AI search visibility in one view",
    ],
  },
  {
    step: "02",
    title: "Analyse",
    copy: "Pinpoint what is holding growth back across technical health, decaying content, competing pages, backlinks, competitors, AI citations and customer reviews.",
    points: [
      "Prioritised site audit and 16 month decay heatmap",
      "Intent aware cannibalisation and cluster audit",
      "Competitor matrix, backlink gaps and social listening",
    ],
  },
  {
    step: "03",
    title: "Optimise",
    copy: "Work from one weekly fix list, ask the built in AI analyst or your own AI assistant via MCP, log every change and get a clear verdict on whether it really worked.",
    points: [
      "Weekly This week action queue ranked by impact",
      "28 day CTR test verdicts with confidence levels",
      "Since you joined progress and white label PDF reports",
    ],
  },
];

const AUDIENCES = [
  {
    who: "Site owners and founders",
    plan: "Free and Starter",
    copy: "Connect one site and get a plain English weekly fix list, Google update alerts, Bing comparison and AI visibility checks without learning a complex enterprise suite.",
  },
  {
    who: "Marketing and growth teams",
    plan: "Pro",
    copy: "Manage up to 3 sites with Sales by channel, Competitor Keyword Matrix, backlink gaps, content clusters, social listening, multi platform reviews and weekly AI answer tracking.",
  },
  {
    who: "Agencies and freelancers",
    plan: "Agency",
    copy: "Run 10 client sites from one All sites view with 3 team seats, 16 months of history, MCP access and white label PDF reports under your own brand. Add sites or keywords any time.",
  },
];

// ---------- Plans & Feature Comparison ----------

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

const CARD: Record<
  "Free" | "Starter" | "Pro" | "Agency",
  { who: string; plus?: string; highlights: string[] }
> = {
  Free: {
    who: "For seeing what costs your site clicks.",
    highlights: [
      "1 site connected to Search Console and Analytics",
      "Every Google Core and Spam update measured",
      "Visibility Gap, content decay and Bing next to Google",
      "5 GEO page checks and 1 site scan a month",
      "Site audit of up to 100 pages",
    ],
  },
  Starter: {
    who: "For owners fixing one site every week.",
    plus: "Everything in Free, plus",
    highlights: [
      "Weekly refresh and unlimited 28 day CTR tests",
      "Intent aware cannibalisation and page change tracking",
      "Weekly AI answers tracking and backlinks",
      "Connect Claude or ChatGPT via MCP",
      "Built in AI analyst and 150 AI credits a month",
    ],
  },
  Pro: {
    who: "For growing brands and marketing teams.",
    plus: "Everything in Starter, plus",
    highlights: [
      "Up to 3 sites on one All sites screen",
      "Sales by channel: SEO vs ads vs AI in leads and revenue",
      "Competitor Keyword Matrix and link gap",
      "Social listening, reviews and content calendar",
      "400 AI credits a month and unlimited GEO checks",
    ],
  },
  Agency: {
    who: "For agencies running client growth.",
    plus: "Everything in Pro, plus",
    highlights: [
      "10 sites, add 3 more whenever you grow",
      "White label 1, 3, 6 and 12 month PDF reports",
      "500 competitor keywords across up to 5 countries",
      "3 team seats and 16 months of history",
      "1,500 AI credits a month shared across sites",
    ],
  },
};

type Cell = string | boolean;
const COMPARE: {
  group: string;
  rows: { feature: string; plans: [Cell, Cell, Cell, Cell, Cell] }[];
}[] = [
  {
    group: "Sites and first party data",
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
    group: "Rankings, updates and CTR",
    rows: [
      { feature: "Visibility Gap", plans: ["Monthly", "Weekly", "Weekly", "Weekly", "Weekly"] },
      {
        feature: "Quick wins, pages losing clicks and rising searches",
        plans: ["Monthly", true, true, true, true],
      },
      {
        feature: "Every Google Core and Spam update measured against your clicks and rankings",
        plans: [true, true, true, true, true],
      },
      {
        feature: "Bing: clicks and positions next to Google, missing pages and URL submission",
        plans: [true, true, true, true, true],
      },
      {
        feature: "Content groups and 16 month content decay heatmap",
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
        feature: "CTR Optimization rewrites, judged after 28 days with a clear verdict",
        plans: [
          "2 a month",
          "No monthly cap",
          "No monthly cap",
          "No monthly cap",
          "No monthly cap",
        ],
      },
      {
        feature: "Automatic page change tracking with 14 day click impact",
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
    group: "AI search and AI workflow",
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
        feature: "AI analyst on every tab: what the data means and what to do first",
        plans: [false, true, true, true, true],
      },
      {
        feature: "AI assistant connector (MCP for Claude and ChatGPT)",
        plans: [false, true, true, true, true],
      },
      {
        feature: "AI credits a month, with top ups",
        plans: [false, "150", "400", "1,500 shared across your sites", "Custom"],
      },
    ],
  },
  {
    group: "Competitors, backlinks and listening",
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

// ---------- FAQs ----------

const FAQS = [
  {
    q: "What is ForgeXD SEO Intelligence?",
    a: "ForgeXD SEO Intelligence is an SEO and AI search platform built on your real Google Search Console, Google Analytics and Bing Webmaster Tools data, combined with technical site crawls, backlinks, competitor tracking, social listening, reviews and AI answer tracking. Instead of handing you raw tables, it turns everything into a prioritised fix list and gives you a clear verdict on whether each change worked.",
  },
  {
    q: "How is this different from traditional SEO suites?",
    a: "Traditional SEO suites rely on estimated third party traffic and large keyword databases that still leave you deciding what to fix first. SEO Intelligence starts from your own search, analytics and conversion data, measures every Google Core and Spam update against your clicks, gives every title rewrite a clear 28 day verdict, tracks AI search and compares SEO directly against paid ads.",
  },
  {
    q: "How does Google Core and Spam update tracking work?",
    a: "Whenever Google rolls out an official Core or Spam update, SEO Intelligence compares your clicks, impressions and average ranking before and after the rollout window and marks the update directly on your performance charts. You see immediately which update lifted or hit your site and which pages moved most.",
  },
  {
    q: "Can I connect SEO Intelligence to Claude or ChatGPT?",
    a: "Yes. Every paid plan includes a secure AI assistant connector (MCP) for account owners and team members. Connect Claude or ChatGPT in a few clicks to ask plain English questions about your live SEO data, review your weekly priorities or draft title and meta rewrites straight into the app.",
  },
  {
    q: "Do I need Google Search Console or Google Analytics?",
    a: "Search Console is free from Google and takes two clicks to connect (or you can upload an export). Connecting Google Analytics and Bing Webmaster Tools is optional, and unlocks Sales by channel, missed leads, visitor quality, AI assistant visits and Bing comparisons.",
  },
  {
    q: "Does SEO Intelligence change anything on my website?",
    a: "No. Access to Search Console and Analytics is strictly read only, and we only crawl your public pages. You choose which changes to publish on your site, and SEO Intelligence tracks the impact. Bing URL submission is optional and asks for separate permission only when you choose to use it.",
  },
  {
    q: "Is my Google and website data safe?",
    a: "Access is read only, stored securely and used solely to produce your reports. We never sell your data, use it for advertising or use it to train AI models. You can disconnect at any time and delete stored data whenever you choose.",
  },
  {
    q: "How is this different from the free on page SEO audit tool?",
    a: "The free tool checks one page's content with no account needed. SEO Intelligence monitors your whole website across Google, Bing, AI search, technical crawls, competitors, reviews and revenue over time, then shows which fixes actually move the needle.",
  },
  {
    q: "Why do title and meta tests take 28 days to measure?",
    a: "Google needs time to recrawl updated pages and test new titles with real searchers at scale. Waiting 28 days filters out short term noise so you get a reliable verdict on whether a rewrite really worked.",
  },
  {
    q: "Can agencies use it for clients, or can ForgeXD run it for me?",
    a: "Both. The Agency plan covers 10 sites, 3 team seats, 16 months of history and white label PDF reports under your own brand, with add on packs as you grow. If you prefer ForgeXD to run growth with you, Growth Roadmaps start from $750 and partnerships from $1,000 a month on the same platform.",
  },
  {
    q: "Can I start for free and cancel at any time?",
    a: "Yes. Sign in with Google to start on the Free plan with no card required. Paid plans can be upgraded or cancelled any time, and yearly billing includes two months free.",
  },
];

// ---------- Helpers ----------

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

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

const primaryButton =
  "btn btn-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-orange";

// ---------- Page ----------

function SeoIntelligencePage() {
  const [period, setPeriod] = useState<"month" | "year">("month");
  return (
    <main className="overflow-hidden bg-background text-foreground">
      {/* Hero */}
      <section className="relative bg-brand-ink text-primary-foreground">
        <SiteHeader />
        <div className="relative z-10 mx-auto grid max-w-[1400px] items-center gap-12 px-5 pb-16 pt-12 md:px-10 md:pb-24 md:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:px-16">
          <div>
            <p className="eyebrow normal-case mb-4 text-brand-orange">ForgeXD SEO Intelligence</p>
            <h1 className="font-display text-[2rem] font-semibold leading-[1.12] tracking-[-0.015em] md:text-[2.75rem] lg:text-[3.25rem]">
              The SEO intelligence platform for Google, Bing and AI search
            </h1>
            <p className="type-lead mt-6 max-w-2xl text-primary-foreground/75">
              Connect your real search and analytics data in two clicks. See which rankings miss
              clicks, how Google updates move your traffic, and where AI search mentions your brand.
            </p>
            <div className="mt-9 flex flex-wrap gap-4">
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
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-primary-foreground/75">
              {[
                "Free plan, no card needed",
                "Read only access to Google and Bing",
                "Paid plans from $19 a month",
              ].map((point) => (
                <li key={point} className="flex items-center gap-2">
                  <Check size={16} className="shrink-0 text-brand-orange" /> {point}
                </li>
              ))}
            </ul>
          </div>
          <HeroPreview />
        </div>
      </section>

      {/* What sets it apart */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">What sets it apart</p>
          <h2 className="type-h2">Why teams move beyond traffic estimates and raw dashboards</h2>
          <p className="type-lead mt-6 max-w-4xl text-muted-foreground">
            Traditional SEO suites rely on estimated third party traffic. Raw dashboards show charts
            without decisions. SEO Intelligence connects your real search, AI and revenue data into
            one system that tells you what to fix first and shows what actually moved.
          </p>
          <div className="mt-14 grid gap-6 md:grid-cols-2">
            {DIFFERENTIATORS.map(({ icon: Icon, title, copy }) => (
              <div key={title} className="border border-foreground/15 bg-card p-8">
                <Icon size={24} className="text-brand-orange" aria-hidden />
                <h3 className="type-h3 mt-5">{title}</h3>
                <p className="type-body mt-4 text-muted-foreground">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5 Platform Pillars */}
      <section className="bg-muted/40 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">Inside the platform</p>
          <h2 className="type-h2">One platform for SEO, Google updates, AI search and revenue</h2>
          <p className="type-lead mt-6 max-w-4xl text-muted-foreground">
            Five connected workflows covering search, Google updates, AI visibility, competitors and
            revenue, so every insight leads directly to an action you can measure.
          </p>
          <PillarShowcase />
        </div>
      </section>

      {/* Understand, Analyse, Optimise */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">UNDERSTAND. ANALYSE. OPTIMISE.</p>
          <h2 className="type-h2">
            How the SEO intelligence platform turns data into measurable growth
          </h2>
          <p className="type-lead mt-6 max-w-4xl text-muted-foreground">
            Built on the same structured SEO and AI search methods ForgeXD uses to grow real
            businesses. Turn website and search data into clear priorities, ship the right changes
            and track the results.
          </p>
          <div className="mt-14 grid gap-px border border-foreground/15 bg-foreground/15 lg:grid-cols-3">
            {STAGES.map((stage) => (
              <div key={stage.title} className="bg-background p-8 md:p-10">
                <p className="text-xs font-bold text-brand-orange">{stage.step}</p>
                <h3 className="type-h3 mt-4">{stage.title}</h3>
                <p className="type-body mt-4 text-muted-foreground">{stage.copy}</p>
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

      {/* MCP & AI highlight strip */}
      <section className="bg-brand-ink px-5 py-16 text-primary-foreground md:px-10 md:py-20 lg:px-16">
        <div className="mx-auto grid max-w-[1400px] items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="eyebrow mb-4 text-brand-orange">Built in AI + Your own AI (MCP)</p>
            <h2 className="type-h2">Ask your live SEO data what to fix this week</h2>
            <p className="type-lead mt-5 max-w-2xl text-primary-foreground/75">
              Every paid tab includes a grounded AI analyst that explains your numbers in plain
              language without ever inventing a figure. Prefer working in Claude or ChatGPT? Connect
              your assistant through our secure MCP connector to inspect priorities, read update
              impacts and save title and meta rewrites straight into your account.
            </p>
          </div>
          <div className="border border-primary-foreground/15 bg-white/5 p-6 md:p-8">
            <p className="eyebrow text-brand-orange">Example assistant prompts</p>
            <ul className="mt-5 space-y-4">
              {[
                "What should I fix first this week across all my sites?",
                "Did the latest Google Core or Spam update hurt any landing pages?",
                "Which high ranking keywords are losing clicks to an AI Overview?",
                "Draft a title and meta rewrite for my biggest Visibility Gap keyword.",
              ].map((prompt) => (
                <li
                  key={prompt}
                  className="flex items-start gap-3 border-b border-primary-foreground/10 pb-4 last:border-b-0 last:pb-0"
                >
                  <TrendingUp size={18} className="mt-1 shrink-0 text-brand-orange" aria-hidden />
                  <span className="type-body text-primary-foreground/90">{prompt}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Who it is for */}
      <section className="bg-muted/40 px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">Who it is for</p>
          <h2 className="type-h2">
            One SEO intelligence platform, from your first site to your clients&apos; sites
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
          <h2 className="type-h2">Start free. Scale when you are ready to grow.</h2>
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

          <details className="group mt-8 border-y border-foreground/20">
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

          <div className="mt-8 flex flex-col gap-6 border border-foreground/15 bg-card p-7 md:flex-row md:items-center md:justify-between">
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
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq-heading" className="px-5 pb-20 md:px-10 md:pb-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-12">
            <p className="eyebrow mb-4 text-brand-orange">Questions</p>
            <h2 id="faq-heading" className="type-h2">
              Questions about ForgeXD SEO Intelligence
            </h2>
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
                <p className="type-lead mt-4 max-w-3xl text-muted-foreground">
                  {item.a}
                  {item.q.startsWith("How is this different from the free") && (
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
                  {item.q.startsWith("Is my Google") && (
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
            <h2 className="type-h2-sm">
              See what your rankings, Google updates and AI search are really doing
            </h2>
            <p className="type-lead mt-4 text-muted-foreground">
              Sign in with Google, connect your site and see your first report in minutes. Free
              plan, no card needed.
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
