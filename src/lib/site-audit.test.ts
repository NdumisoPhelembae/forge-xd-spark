import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import {
  actionPlan,
  analyseCrawl,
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
