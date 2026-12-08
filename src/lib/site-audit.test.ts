import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import {
  actionPlan,
  analyseCrawl,
  applySkips,
  builtInSkip,
  skipChoices,
  matchesSkip,
  readSchema,
  crawlable,
  errorLogRows,
  parsePage,
  parseRobots,
  robotsAllows,
  type CrawledPage,
} from "./site-audit";

const page = (url: string, extra: Partial<CrawledPage> = {}): CrawledPage => ({
  url,
  status: 200,
  html: true,
  title: `Title for ${url}`,
  meta: "A".repeat(130) + url,
  depth: 1,
  inSitemap: false,
  linkedFrom: [],
  inlinks: 1,
  ...extra,
});

const base = {
  homeUrl: "https://a.com/",
  homeBlocked: false,
  limitReached: false,
  robotsNote: "",
  sitemapPages: 0,
  speed: [],
  speedCheckedAt: null,
  speedNote: "",
  cannibalisation: null,
};

describe("site audit", () => {
  it("reads title, description, noindex, canonical and links", () => {
    const p = parsePage(
      `<html><head><title> Lot size &amp; risk </title>
       <meta content="Learn lots" name="description"><meta name="robots" content="noindex, follow">
       <link rel="canonical" href="/lots/"></head><body>
       <a href="/a#top">A</a><a href='https://b.com/x'>B</a><a href="mailto:x@a.com">m</a>
       <script>var s = '<a href="/hidden">';</script></body></html>`,
      "https://a.com/lots/?ref=1",
    );
    assert.equal(p.title, "Lot size & risk");
    assert.equal(p.meta, "Learn lots");
    assert.equal(p.noindex, true);
    assert.equal(p.canonical, "https://a.com/lots/");
    assert.deepEqual(p.links, ["https://a.com/a", "https://b.com/x"]);
    assert.equal(crawlable("https://a.com/file.pdf"), false);
    assert.equal(crawlable("https://a.com/wp-admin/x"), false);
  });

  it("follows robots.txt rules for all crawlers", () => {
    const rules = parseRobots(
      "User-agent: Googlebot\nDisallow: /g\n\nUser-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\nDisallow: /*.pdf$\n",
    );
    assert.equal(robotsAllows(rules, "https://a.com/g"), true);
    assert.equal(robotsAllows(rules, "https://a.com/wp-admin/x"), false);
    assert.equal(robotsAllows(rules, "https://a.com/wp-admin/admin-ajax.php"), true);
    assert.equal(robotsAllows(rules, "https://a.com/a.pdf"), false);
    assert.equal(robotsAllows(parseRobots("User-agent: *\nDisallow: /"), "https://a.com/"), false);
  });

  it("builds the error log with severities from the SOP", () => {
    const result = analyseCrawl({
      ...base,
      pages: [
        page("https://a.com/", { title: "" }),
        page("https://a.com/gone", {
          status: 404,
          html: false,
          inlinks: 2,
          linkedFrom: ["https://a.com/", "https://a.com/b"],
        }),
        page("https://a.com/old", { status: 301, html: false, redirectTo: "https://a.com/mid" }),
        page("https://a.com/mid", {
          status: 301,
          html: false,
          redirectTo: "https://a.com/new",
          inlinks: 0,
        }),
        page("https://a.com/b", { meta: "" }),
        page("https://a.com/c", { title: "Same", meta: "M".repeat(130) }),
        page("https://a.com/d", { title: "Same", meta: "M".repeat(130) }),
        page("https://a.com/copy", { title: "", canonical: "https://a.com/b" }),
        page("https://a.com/hidden", { noindex: true, inSitemap: true }),
      ],
      speed: [{ url: "https://a.com/", source: "field", lcp: 3.1, fcp: 1.2, cls: 0.05 }],
      cannibalisation: { count: 2, checkedAt: "2026-11-01" },
    });
    const types = result.groups.map((g) => `${g.severity}:${g.type}:${g.issues.length}`);
    assert.deepEqual(types, [
      "Critical:broken_page:1",
      "Critical:missing_title:1",
      "High:redirected_link:1",
      "High:missing_meta:1",
      "High:noindex_in_sitemap:1",
      "High:slow_lcp:1",
      "Medium:duplicate_meta:2",
      "Medium:duplicate_title:2",
    ]);
    const redirect = result.groups.find((g) => g.type === "redirected_link")!.issues[0]!;
    assert.match(redirect.detail, /to https:\/\/a\.com\/new$/);
    assert.deepEqual(result.summary.counts, { Critical: 2, High: 4, Medium: 4 });
    const plan = actionPlan(result);
    assert.match(plan[0]!.addresses, /Broken pages/);
    assert.match(plan[1]!.addresses, /cannibalisation \(2\)/);
    assert.match(plan[2]!.addresses, /Largest Contentful Paint/);
    assert.equal(errorLogRows(result).length, 10);
  });
});

describe("site audit head reading", () => {
  it("finds the title after a very long inline style block", () => {
    const html = `<html><head><style>${"a{}".repeat(150_000)}</style><title>Late title</title></head><body><svg><title>Icon</title></svg></body></html>`;
    assert.equal(parsePage(html, "https://a.com/").title, "Late title");
  });
});

test("structured data: types, broken blocks and missing properties", () => {
  const html = `<html><head>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
      {"@type":"Organization","name":"GT","url":"https://gt.co"},
      {"@type":["BlogPosting"],"headline":"Lots","datePublished":"2026-01-01","image":"x.jpg"}]}</script>
    <script type="application/ld+json">{"@type":"FAQPage",}</script>
  </head><body><div itemscope itemtype="https://schema.org/BreadcrumbList"></div></body></html>`;
  const s = readSchema(html);
  assert.deepEqual(s.types.sort(), ["BlogPosting", "BreadcrumbList", "Organization"]);
  assert.equal(s.invalid, 1);
  assert.deepEqual(s.missing.sort(), ["BlogPosting: author", "Organization: logo"]);
});

test("pages without structured data are flagged, old crawls are not", () => {
  const base = {
    status: 200,
    html: true,
    depth: 0,
    inSitemap: true,
    linkedFrom: [],
    inlinks: 1,
    title: "A good title",
    meta: "x".repeat(130),
  };
  const result = analyseCrawl({
    pages: [
      { ...base, url: "https://a.co/", schemaTypes: ["WebSite"], schemaInvalid: 0 },
      { ...base, url: "https://a.co/post", schemaTypes: [], schemaInvalid: 0, title: "Post title" },
      { ...base, url: "https://a.co/old", title: "Old title", meta: "y".repeat(130) },
    ],
    homeUrl: "https://a.co/",
    homeBlocked: false,
    limitReached: false,
    robotsNote: "",
    sitemapPages: 3,
    speed: [],
    speedCheckedAt: null,
    speedNote: "",
    cannibalisation: null,
  });
  const of = (t: string) => result.groups.find((g) => g.type === t)?.issues.map((i) => i.url) ?? [];
  assert.deepEqual(of("schema_missing"), ["https://a.co/post"]);
  assert.deepEqual(of("schema_incomplete"), ["https://a.co/"]);
  assert.deepEqual(result.summary.schema, { pages: 2, withSchema: 1, types: { WebSite: 1 } });
});

// Pages not meant for search (Ndumiso, 8 December 2026): paginated archives,
// cart, checkout, wishlist and certificate pages were flagged for duplicate and
// missing titles. They are left out, and the user can mark more.
describe("pages not meant for search", () => {
  const crawl = (pages: CrawledPage[]) =>
    analyseCrawl({
      pages,
      homeUrl: "https://g.co/",
      homeBlocked: false,
      limitReached: false,
      robotsNote: "",
      sitemapPages: 0,
      speed: [],
      speedCheckedAt: null,
      speedNote: "",
      cannibalisation: null,
    });
  const types = (r: ReturnType<typeof crawl>) =>
    Object.fromEntries(r.groups.map((g) => [g.type, g.issues.map((i) => i.url)]));

  it("recognises them from the address", () => {
    for (const u of [
      "https://g.co/blog/page/2/",
      "https://g.co/?paged=3",
      "https://g.co/cart/",
      "https://g.co/cart-3/",
      "https://g.co/checkout-2/",
      "https://g.co/wishlist-2/",
      "https://g.co/customer-dashboard/",
      "https://g.co/certificates/9536/",
    ])
      assert.ok(builtInSkip(u), u);
    for (const u of [
      "https://g.co/blog/",
      "https://g.co/account-based-marketing/",
      "https://g.co/cartography/",
      "https://g.co/courses/qml-trading-course/",
    ])
      assert.equal(builtInSkip(u), null, u);
  });

  it("recognises them from the HTML", () => {
    assert.equal(
      parsePage('<head><link rel="prev" href="/blog/"></head><body></body>', "https://g.co/x/")
        .skip,
      "pagination",
    );
    assert.equal(
      parsePage('<head></head><body class="page woocommerce-checkout">', "https://g.co/pay/").skip,
      "utility",
    );
    assert.equal(parsePage("<head></head><body>", "https://g.co/x/").skip, null);
  });

  it("leaves them out of duplicates and missing titles, and drops links only they carry", () => {
    const same = { title: "Blog - G", meta: "m".repeat(130) };
    const raw = crawl([
      page("https://g.co/blog/", same),
      page("https://g.co/blog/page/2/", same),
      page("https://g.co/blog/page/3/", same),
      page("https://g.co/cart/", { title: "Cart - G" }),
      page("https://g.co/cart-2/", { title: "Cart - G" }),
      page("https://g.co/certificates/1/", { title: "" }),
      page("https://g.co/about/", { title: "" }),
      page("https://g.co/shop-2/", {
        status: 410,
        html: false,
        inlinks: 2,
        linkedFrom: ["https://g.co/cart-2/", "https://g.co/checkout-3/"],
      }),
    ]);
    const before = types(raw);
    assert.ok(before["duplicate_title"]?.includes("https://g.co/cart/"));
    const result = applySkips(raw, []);
    const after = types(result);
    assert.equal(after["duplicate_title"], undefined, "blog and cart copies are not duplicates");
    assert.equal(after["duplicate_meta"], undefined);
    assert.deepEqual(after["missing_title"], ["https://g.co/about/"]);
    assert.equal(after["broken_page"], undefined, "only cart and checkout copies link to it");
    assert.equal(result.summary.skipped?.pagination, 2);
    assert.ok((result.summary.skipped?.utility ?? 0) >= 3);
    // Running it again on the stored audit changes nothing.
    assert.deepEqual(applySkips(result, []).groups, result.groups);
  });

  it("learns the user's own patterns, and can undo them", () => {
    const raw = crawl([page("https://g.co/members/a/", { title: "" }), page("https://g.co/b/")]);
    const choice = skipChoices("https://g.co/members/a/");
    assert.equal(choice.like, "/members/*");
    const skipped = applySkips(raw, [choice.like!]);
    assert.equal(types(skipped)["missing_title"], undefined);
    assert.equal(skipped.summary.skipped?.yours, 1);
    const back = applySkips(skipped, []);
    assert.deepEqual(types(back)["missing_title"], ["https://g.co/members/a/"]);
    assert.ok(matchesSkip("/cart-*", "https://g.co/cart/"));
    assert.ok(!matchesSkip("/cart-*", "https://g.co/cartography/"));
  });
});

// ---------- crawling gently (8 December 2026) ----------
import { canStartCrawl, crawlDelayMs, crawlTimeBudgetMs, nextPace, startPace } from "./site-audit";

test("robots.txt crawl delay applies only from the group for all crawlers, capped at 3 seconds", () => {
  assert.equal(
    crawlDelayMs("User-agent: Bingbot\nCrawl-delay: 10\n\nUser-agent: *\nDisallow: /x"),
    0,
  );
  assert.equal(crawlDelayMs("User-agent: *\nCrawl-delay: 2"), 2000);
  assert.equal(crawlDelayMs("User-agent: *\nCrawl-delay: 30"), 3000);
  assert.equal(crawlDelayMs("User-agent: *\nCrawl-delay: nonsense"), 0);
});

test("a site that asks for a delay is crawled one page at a time", () => {
  assert.deepEqual(startPace(4, 150, 2000), { workers: 1, delayMs: 2000, avgMs: 0, slowed: false });
  assert.equal(startPace(4, 150, 0).workers, 4);
});

test("a strained site slows the crawl, and a quick one gets its pace back step by step", () => {
  const limits = { maxWorkers: 4, baseDelayMs: 150, robotsDelayMs: 0 };
  let pace = startPace(4, 150, 0);
  pace = nextPace(pace, 200, 429, limits);
  assert.equal(pace.workers, 1);
  assert.equal(pace.delayMs, 1000);
  assert.equal(pace.slowed, true);
  pace = nextPace(pace, 200, 503, limits);
  assert.equal(pace.delayMs, 2000);
  for (let i = 0; i < 3; i++) pace = nextPace(pace, 200, 503, limits);
  assert.equal(pace.delayMs, 3000, "never more than 3 seconds");
  for (let i = 0; i < 30; i++) pace = nextPace(pace, 200, 200, limits);
  assert.equal(pace.workers, 4);
  assert.equal(pace.delayMs, 150);
  assert.equal(pace.slowed, true, "the audit still says the site was slow");
});

test("slow answers alone slow the crawl", () => {
  const limits = { maxWorkers: 4, baseDelayMs: 150, robotsDelayMs: 0 };
  let pace = startPace(4, 150, 0);
  for (let i = 0; i < 5; i++) pace = nextPace(pace, 6000, 200, limits);
  assert.equal(pace.workers, 1);
});

test("a site's own crawl delay is never sped past", () => {
  const limits = { maxWorkers: 4, baseDelayMs: 150, robotsDelayMs: 2000 };
  let pace = startPace(4, 150, 2000);
  for (let i = 0; i < 20; i++) pace = nextPace(pace, 100, 200, limits);
  assert.equal(pace.workers, 1);
  assert.equal(pace.delayMs, 2000);
});

test("large crawls run one at a time, at most two crawls together, none when memory is tight", () => {
  assert.equal(canStartCrawl([], { pageLimit: 5000 }, 0.3), true);
  assert.equal(canStartCrawl([{ pageLimit: 5000 }], { pageLimit: 2000 }, 0.3), false);
  assert.equal(canStartCrawl([{ pageLimit: 5000 }], { pageLimit: 500 }, 0.3), true);
  assert.equal(
    canStartCrawl([{ pageLimit: 100 }, { pageLimit: 500 }], { pageLimit: 100 }, 0.3),
    false,
  );
  assert.equal(canStartCrawl([], { pageLimit: 100 }, 0.7), false);
});

test("the time budget grows with the crawl, from 12 minutes to an hour", () => {
  assert.equal(crawlTimeBudgetMs(100), 12 * 60_000);
  assert.equal(crawlTimeBudgetMs(5000), 25 * 60_000);
  assert.equal(crawlTimeBudgetMs(50_000), 60 * 60_000);
});
