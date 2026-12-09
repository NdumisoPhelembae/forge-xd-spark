import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight, Check } from "lucide-react";
import { FooterLinks } from "../components/FooterLinks";
import { ZoomableImage } from "../components/ZoomableImage";
import { SiteHeader } from "../components/SiteHeader";
import signatureBackground from "../assets/forgexd-signature-background.webp";
import gscEarly from "../assets/ghosttraders-gsc-achievements-3k-6k.webp";
import gscLate from "../assets/ghosttraders-gsc-achievements-7k-13k.webp";
import { breadcrumbSchema, canonicalLink, socialMeta } from "../lib/site";

const PATH = "/case-studies/ghosttraders";
const TITLE =
  "How ForgeXD Grew an E-Learning Platform to 13,000+ Monthly Clicks Through Organic SEO";
const DESCRIPTION =
  "How ForgeXD grew GhostTraders, a forex education platform, from zero to 13,000+ monthly Google clicks with organic search alone, after paid ads were closed to the niche.";

export const Route = createFileRoute("/case-studies/ghosttraders")({
  head: () => ({
    links: [canonicalLink(PATH)],
    meta: [
      ...socialMeta(PATH),
      {
        "script:ld+json": breadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "GhostTraders case study", path: PATH },
        ]),
      },
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: GhostTradersCaseStudy,
});

const STATS = [
  { value: "7 years", label: "GhostTraders built and run" },
  { value: "13,000+", label: "Monthly clicks from Google at the peak" },
  { value: "14,500+", label: "Students on the platform" },
  { value: "20,000+", label: "Monthly visitors after the move to a new domain" },
];

const WORK = [
  {
    title: "Technical SEO foundation",
    items: [
      "Crawl management in Google Search Console, XML sitemaps and robots.txt",
      "Canonical tags so duplicate pages stopped competing",
      "Internal linking built to spread authority across a large, multi category site",
      "Core Web Vitals: WP Rocket caching, image compression and render blocking scripts",
      "Schema on course pages, FAQs and breadcrumbs for rich results",
    ],
  },
  {
    title: "Content and keyword strategy",
    items: [
      "Keyword research and competitor gap analysis in SEMrush",
      "Every piece mapped to one search intent",
      "On-page optimisation with Yoast SEO",
      "Titles, meta descriptions, headings and alt text treated as conversion elements",
    ],
  },
  {
    title: "WordPress SEO infrastructure",
    items: [
      "One platform running WooCommerce, LearnDash and memberships",
      "URL architecture, categories and page hierarchy planned for topical authority",
      "Redirects managed through every restructure to protect ranking equity",
    ],
  },
];

/** Google Search Console achievements: clicks in the past 28 days, and the date each was reached. */
const MILESTONES: { clicks: number; date: string; label: string }[] = [
  { clicks: 3000, date: "2022-08-29", label: "Aug 2022" },
  { clicks: 3500, date: "2023-01-14", label: "Jan 2023" },
  { clicks: 4000, date: "2023-01-23", label: "Jan 2023" },
  { clicks: 4500, date: "2023-02-05", label: "Feb 2023" },
  { clicks: 5000, date: "2023-02-16", label: "Feb 2023" },
  { clicks: 5500, date: "2023-02-25", label: "Feb 2023" },
  { clicks: 6000, date: "2023-03-14", label: "Mar 2023" },
  { clicks: 7000, date: "2023-03-22", label: "Mar 2023" },
  { clicks: 8000, date: "2023-03-30", label: "Mar 2023" },
  { clicks: 9000, date: "2023-04-07", label: "Apr 2023" },
  { clicks: 10000, date: "2023-05-11", label: "May 2023" },
  { clicks: 11000, date: "2023-08-13", label: "Aug 2023" },
  { clicks: 12000, date: "2023-08-20", label: "Aug 2023" },
  { clicks: 13000, date: "2024-04-04", label: "Apr 2024" },
];

const SCREENSHOTS = [
  {
    src: gscEarly,
    width: 1437,
    height: 1394,
    alt: "Google Search Console achievements for GhostTraders, from 3K to 6K clicks in 28 days",
    caption: "Search Console achievements: 3K to 6K clicks in 28 days.",
  },
  {
    src: gscLate,
    width: 1120,
    height: 1086,
    alt: "Google Search Console achievements for GhostTraders, from 7K to 13K clicks in 28 days",
    caption: "Search Console achievements: 7K to 13K clicks in 28 days.",
  },
];

function ClicksChart() {
  const w = 880;
  const h = 360;
  const pad = { top: 24, right: 32, bottom: 48, left: 64 };
  const start = Date.parse("2022-08-01");
  const end = Date.parse("2024-05-01");
  const x = (date: string) =>
    pad.left + ((Date.parse(date) - start) / (end - start)) * (w - pad.left - pad.right);
  const y = (clicks: number) => pad.top + (1 - clicks / 14000) * (h - pad.top - pad.bottom);
  const line = MILESTONES.map((m, i) => `${i ? "L" : "M"}${x(m.date)},${y(m.clicks)}`).join(" ");
  const ticks = [0, 3500, 7000, 10500, 14000];
  const months = [
    { date: "2022-09-01", label: "Sep 2022" },
    { date: "2023-01-01", label: "Jan 2023" },
    { date: "2023-05-01", label: "May 2023" },
    { date: "2023-09-01", label: "Sep 2023" },
    { date: "2024-01-01", label: "Jan 2024" },
    { date: "2024-04-15", label: "Apr 2024" },
  ];
  const last = MILESTONES[MILESTONES.length - 1]!;
  const callouts = [MILESTONES[0]!, MILESTONES[10]!, last];
  return (
    <figure>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-auto w-full"
        role="img"
        aria-labelledby="clicks-chart-title"
      >
        <title id="clicks-chart-title">
          GhostTraders clicks from Google in 28 days: 3,000 in August 2022, 10,000 in May 2023 and
          13,000 in April 2024.
        </title>
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={pad.left}
              x2={w - pad.right}
              y1={y(t)}
              y2={y(t)}
              className="stroke-foreground/10"
            />
            <text
              x={pad.left - 12}
              y={y(t) + 4}
              textAnchor="end"
              className="fill-muted-foreground text-[13px]"
            >
              {t === 0 ? "0" : `${t / 1000}K`}
            </text>
          </g>
        ))}
        {months.map((m) => (
          <text
            key={m.label}
            x={x(m.date)}
            y={h - pad.bottom + 28}
            textAnchor="middle"
            className="fill-muted-foreground text-[13px]"
          >
            {m.label}
          </text>
        ))}
        <path
          d={line}
          fill="none"
          className="stroke-brand-orange"
          strokeWidth={3}
          strokeLinejoin="round"
        />
        {MILESTONES.map((m) => (
          <circle
            key={m.date}
            cx={x(m.date)}
            cy={y(m.clicks)}
            r={4}
            className="fill-brand-orange"
          />
        ))}
        {callouts.map((m) => (
          <text
            key={m.date}
            x={x(m.date)}
            y={y(m.clicks) - 14}
            textAnchor={m === last ? "end" : "middle"}
            className="fill-foreground text-[14px] font-semibold"
          >
            {`${(m.clicks / 1000).toFixed(0)}K, ${m.label}`}
          </text>
        ))}
      </svg>
      <figcaption className="type-small mt-4 text-muted-foreground">
        Clicks from Google in the past 28 days, each point a Search Console achievement on the date
        it was reached.
      </figcaption>
    </figure>
  );
}

function GhostTradersCaseStudy() {
  return (
    <main className="overflow-hidden bg-background text-foreground">
      <section className="relative overflow-hidden bg-brand-ink text-primary-foreground">
        <img
          src={signatureBackground}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <div className="hero-overlay absolute inset-0" aria-hidden="true" />
        <SiteHeader />
        <div className="relative mx-auto max-w-[1400px] px-5 pb-[8svh] pt-[6svh] md:px-10 lg:px-16">
          <p className="eyebrow mb-4 text-brand-orange">Case study</p>
          <h1 className="type-h1">
            How ForgeXD Grew an E-Learning Platform to 13,000+ Monthly Clicks Through Organic SEO
          </h1>
          <p className="type-lead mt-6 text-primary-foreground/70">
            GhostTraders started from zero: no organic traffic, no rankings and no ads. ForgeXD grew
            it to 13,000+ monthly clicks through organic search alone. This is where the ForgeXD SEO
            method comes from.
          </p>
          <dl className="mt-14 grid gap-px border border-primary-foreground/15 bg-primary-foreground/15 sm:grid-cols-2 lg:grid-cols-4">
            {STATS.map((stat) => (
              <div key={stat.label} className="flex flex-col bg-brand-ink/90 p-6">
                <dt className="type-small order-2 mt-2 text-primary-foreground/70">{stat.label}</dt>
                <dd className="type-h2 order-1">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">The challenge</p>
          <h2 className="type-h2">No authority, no ads, one of the hardest niches online.</h2>
          <p className="type-lead mt-6 text-muted-foreground">
            GhostTraders started with no domain authority, no search presence and no brand
            recognition, in financial education. Google Ads and Facebook Ads don&rsquo;t accept
            forex education, so paid traffic was never an option. Every visitor and every course
            enrolment had to come from organic search, on a WordPress platform that combined
            courses, a shop and memberships, with technical SEO problems most sites never face.
          </p>
        </div>
      </section>

      <section className="bg-brand-ink px-5 py-20 text-primary-foreground md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">The approach</p>
          <h2 className="type-h2">Three parts, worked on together.</h2>
          <p className="type-lead mt-6 text-primary-foreground/70">
            Rankings came from fixing the site, writing for real searches and keeping a complex
            WordPress platform clean at the same time, not from any single trick.
          </p>
          <div className="mt-14 grid gap-px border border-primary-foreground/15 bg-primary-foreground/15 lg:grid-cols-3">
            {WORK.map((part, i) => (
              <div key={part.title} className="bg-brand-ink p-8">
                <p className="eyebrow text-brand-orange">{String(i + 1).padStart(2, "0")}</p>
                <h3 className="type-h3 mt-3">{part.title}</h3>
                <ul className="mt-6 space-y-3">
                  {part.items.map((item) => (
                    <li
                      key={item}
                      className="type-body flex items-start gap-3 text-primary-foreground/70"
                    >
                      <Check size={18} className="mt-1 shrink-0 text-brand-orange" aria-hidden />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">The results</p>
          <h2 className="type-h2">Verified in Google Search Console.</h2>
          <p className="type-lead mt-6 text-muted-foreground">
            GhostTraders went from zero organic clicks to 13,000 a month. Search Console records its
            first milestone, 3,000 clicks a month, in August 2022, and 13,000 by April 2024. The
            fastest stretch came between January and May 2023, from 3,500 to 10,000.
          </p>
          <div className="mt-14 border border-foreground/15 bg-card p-6 md:p-10">
            <ClicksChart />
          </div>
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            {SCREENSHOTS.map((shot) => (
              <figure key={shot.src} className="border border-foreground/15 bg-card p-4">
                <ZoomableImage
                  src={shot.src}
                  alt={shot.alt}
                  width={shot.width}
                  height={shot.height}
                  className="h-auto w-full"
                />
                <figcaption className="type-small mt-4 text-muted-foreground">
                  {shot.caption} Click to zoom.
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="type-body mt-10 border-l-2 border-brand-orange pl-6 text-muted-foreground">
            These numbers come from the original domain, ghosttraders.co.za. After GhostTraders
            moved to ghosttraders.co, traffic kept growing and passed 20,000 visitors a month.
          </p>
        </div>
      </section>

      <section className="bg-brand-ink px-5 py-20 text-primary-foreground md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">What it means for you</p>
          <h2 className="type-h2">The same method, now for your business.</h2>
          <p className="type-lead mt-6 text-primary-foreground/70">
            Everything learned growing GhostTraders is built into how ForgeXD works, from our SEO
            and content strategy service to SEO Intelligence, the tool that finds the clicks your
            rankings are missing.
          </p>
          <div className="mt-10 flex flex-wrap gap-5">
            <Link to="/contact" className="btn btn-primary">
              Book a call
              <ArrowUpRight size={20} aria-hidden />
            </Link>
            <Link to="/services/seo-content-strategy" className="btn btn-secondary">
              SEO &amp; Content Strategy
              <span className="btn-icon">
                <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
              </span>
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-primary-foreground/15 bg-brand-ink px-5 py-10 text-sm text-primary-foreground/70 md:px-10 lg:px-16">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 sm:flex-row sm:justify-between">
          <span>© 2026 ForgeXD</span>
          <FooterLinks />
        </div>
      </footer>
    </main>
  );
}
