import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTrends, ctrAt, matrixVisibility, siteHealth, visibilityPct } from "./seo-insights";
import type { AuditResult } from "./site-audit";

const audit = (
  groups: Array<{ severity: "Critical" | "High" | "Medium"; urls: string[] }>,
  pages = 100,
) =>
  ({
    summary: {
      pagesCrawled: pages,
      htmlPages: pages,
      limitReached: false,
      robotsNote: "",
      sitemapPages: 0,
      counts: { Critical: 0, High: 0, Medium: 0 },
    },
    groups: groups.map((g, i) => ({
      type: "missing_meta",
      severity: g.severity,
      title: `Check ${i}`,
      impact: "",
      steps: [],
      week: 2,
      issues: g.urls.map((url) => ({
        type: "missing_meta",
        severity: g.severity,
        url,
        detail: "",
      })),
    })),
    speed: [],
    speedCheckedAt: null,
    speedNote: "",
    cannibalisation: null,
  }) as unknown as AuditResult;

test("Site Health: no issues is 100, spread and severity cost more", () => {
  assert.equal(siteHealth(audit([])).score, 100);
  // One page with a Medium issue: 3 x 0.4 = 1.2 points.
  assert.equal(siteHealth(audit([{ severity: "Medium", urls: ["a"] }])).score, 99);
  // A Critical issue on a fifth of the site costs the full 20.
  const urls = Array.from({ length: 20 }, (_, i) => `p${i}`);
  assert.equal(siteHealth(audit([{ severity: "Critical", urls }])).score, 80);
  const h = siteHealth(
    audit([
      { severity: "High", urls: ["a"] },
      { severity: "Critical", urls },
    ]),
  );
  assert.equal(h.costs[0]!.severity, "Critical");
  assert.equal(h.score, 77);
});

test("Visibility uses the SOP-001 click rate by position", () => {
  assert.equal(ctrAt(1), 0.28);
  assert.equal(ctrAt(5), 0.06);
  assert.equal(ctrAt(25), 0);
  assert.equal(visibilityPct([1, 1]), 100);
  assert.equal(visibilityPct([1, null]), 50);
  assert.equal(visibilityPct([]), null);
  const v = matrixVisibility(
    [
      { you: 12, competitors: [16, 1, null], checkedOn: "2026-11-30" },
      { you: null, competitors: [null, null, null], checkedOn: "2026-11-30" },
      { you: 1, competitors: [2, null, null], checkedOn: null },
    ],
    ["a.com", "b.com", "c.com"],
  )!;
  assert.equal(v.you, 1.8);
  assert.equal(v.competitors[1]!.pct, 50);
  assert.equal(v.competitors[2]!.pct, 0);
});

test("Trends: quick wins, losing pages and rising searches", () => {
  const t = computeTrends({
    window: { start: "a", end: "b", previousStart: "c", previousEnd: "d" },
    queriesNow: [
      { key: "order block trading", clicks: 2, impressions: 400, position: 7 },
      { key: "ghosttraders login", clicks: 50, impressions: 400, position: 6 },
      { key: "fair value gap", clicks: 40, impressions: 300, position: 2 },
      { key: "new term", clicks: 1, impressions: 150, position: 9 },
    ],
    queriesBefore: [{ key: "order block trading", clicks: 2, impressions: 100, position: 9 }],
    pagesNow: [
      { key: "https://x.co/a", clicks: 5, impressions: 900, position: 8 },
      { key: "https://x.co/b", clicks: 100, impressions: 900, position: 3 },
    ],
    pagesBefore: [
      { key: "https://x.co/a", clicks: 40, impressions: 1000, position: 4 },
      { key: "https://x.co/b", clicks: 95, impressions: 900, position: 3 },
      { key: "https://x.co/gone", clicks: 30, impressions: 300, position: 5 },
    ],
    brandTerms: ["ghosttraders"],
  });
  assert.deepEqual(
    t.quickWins.map((q) => q.query),
    ["order block trading", "new term"],
  );
  assert.equal(t.quickWins[0]!.gain, 42);
  assert.deepEqual(
    t.losingPages.map((p) => p.page),
    ["https://x.co/a", "https://x.co/gone"],
  );
  assert.deepEqual(
    t.rising.map((r) => [r.query, r.isNew]),
    [
      ["order block trading", false],
      ["fair value gap", true],
      ["new term", true],
    ],
  );
  assert.equal(t.now.clicks, 105);
  assert.equal(t.before.clicks, 165);
  assert.equal(t.now.keywords, 4);
});

test("Link suggestions: pages on topic that do not link to the ranking page yet", async () => {
  const { addLinkSuggestions, pagesToInspect } = await import("./seo-insights");
  const inventory = [
    { u: "https://x.co/order-blocks", t: "What are order blocks", l: [] },
    { u: "https://x.co/breaker-blocks", t: "Breaker block vs mitigation block", l: [] },
    { u: "https://x.co/smc", t: "Smart money concepts guide", l: [0] },
    { u: "https://x.co/about", t: "About us", l: [] },
  ];
  const wins = [
    { query: "order block trading", position: 8, impressions: 400, clicks: 2, gain: 42 },
    { query: "unseen", position: 9, impressions: 100, clicks: 0, gain: 11 },
  ];
  const out = addLinkSuggestions(
    wins,
    [
      { query: "order block trading", page: "https://x.co/order-blocks/", impressions: 400 },
      { query: "breaker block trading", page: "https://x.co/breaker-blocks", impressions: 300 },
      { query: "order flow", page: "https://x.co/about", impressions: 5 },
    ],
    inventory,
  );
  assert.equal(out[0]!.page, "https://x.co/order-blocks/");
  assert.equal(out[0]!.inlinks, 1);
  // Breaker blocks ranks for related searches; smc already links; about only shares "order".
  assert.deepEqual(
    out[0]!.links!.map((l) => l.from),
    ["https://x.co/breaker-blocks", "https://x.co/about"],
  );
  assert.match(out[0]!.links![0]!.reason, /Ranks for related searches/);
  assert.deepEqual(out[1]!.links, []);
  // Without a crawl: the ranking page is known, links wait.
  const noCrawl = addLinkSuggestions(
    wins,
    [{ query: "order block trading", page: "https://x.co/a", impressions: 1 }],
    [],
  );
  assert.equal(noCrawl[0]!.links, undefined);
  assert.equal(noCrawl[0]!.page, "https://x.co/a");

  const pages = pagesToInspect(
    inventory,
    [{ key: "https://x.co/smc", clicks: 50, impressions: 900, position: 3 }],
    out,
    4,
  );
  assert.deepEqual(pages, [
    "https://x.co/order-blocks",
    "https://x.co/breaker-blocks",
    "https://x.co/smc",
  ]);
});

test("Indexing reasons map Google's coverage to a fix", async () => {
  const { indexIssue } = await import("./seo-insights");
  assert.equal(indexIssue({ verdict: "PASS", coverage: "Submitted and indexed" }), null);
  assert.equal(
    indexIssue({ verdict: "NEUTRAL", coverage: "Crawled - currently not indexed" })!.key,
    "crawled",
  );
  assert.equal(
    indexIssue({ verdict: "NEUTRAL", coverage: "Discovered - currently not indexed" })!.key,
    "discovered",
  );
  assert.equal(indexIssue({ verdict: "FAIL", coverage: "Soft 404" })!.key, "soft404");
  assert.equal(indexIssue({ verdict: "FAIL", coverage: "Not found (404)" })!.key, "notfound");
  assert.equal(
    indexIssue({
      verdict: "NEUTRAL",
      coverage: "Duplicate, Google chose different canonical than user",
    })!.key,
    "canonical",
  );
  assert.equal(indexIssue({ verdict: "NEUTRAL", coverage: "Something new" })!.key, "other");
});

test("Keyword map: main keyword per page, shared keywords, pages ranking for nothing", async () => {
  const { buildKeywordMap } = await import("./seo-insights");
  const map = buildKeywordMap(
    [
      { query: "order blocks", page: "https://x.co/a", impressions: 900, clicks: 40, position: 3 },
      {
        query: "order block forex",
        page: "https://x.co/a",
        impressions: 200,
        clicks: 5,
        position: 5,
      },
      { query: "order blocks", page: "https://x.co/b", impressions: 300, clicks: 2, position: 9 },
      { query: "ghost trading", page: "https://x.co/b", impressions: 100, clicks: 30, position: 1 },
      { query: "fvg indicator", page: "https://x.co/a", impressions: 120, clicks: 0, position: 34 },
    ],
    [
      { u: "https://x.co/a", t: "A", l: [] },
      { u: "https://x.co/c", t: "C", l: [] },
    ],
    ["ghost"],
  );
  const a = map.rows.find((r) => r.page === "https://x.co/a")!;
  const b = map.rows.find((r) => r.page === "https://x.co/b")!;
  const c = map.rows.find((r) => r.page === "https://x.co/c")!;
  assert.equal(a.keyword, "order blocks");
  assert.equal(a.flag, null);
  assert.equal(b.keyword, "order blocks");
  assert.equal(b.flag, "split");
  assert.equal(b.sharedWith, "https://x.co/a");
  assert.equal(c.flag, "none");
  assert.deepEqual(
    map.unserved.map((u) => u.query),
    ["fvg indicator"],
  );
});
