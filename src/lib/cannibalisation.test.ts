import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countSwaps,
  findCannibalisation,
  judge,
  mainQueries,
  normalisePage,
  resultOverlap,
  searchesToCompare,
  urlKey,
} from "./cannibalisation";

const row = (
  query: string,
  page: string,
  clicks: number,
  impressions: number,
  position: number,
) => ({
  query,
  page,
  clicks,
  impressions,
  position,
});

describe("cannibalisation finder", () => {
  const rows = [
    row("lot size calculator", "https://gt.co/lot-size/", 80, 1000, 3),
    row("lot size calculator", "https://gt.co/calculators/", 10, 600, 6),
    row("lot size calculator", "https://gt.co/blog/risk/", 0, 50, 30),
    row("what is a pip", "https://gt.co/pip/", 40, 800, 2),
    row("what is a pip", "https://gt.co/pip/#example", 5, 100, 2),
    row("forex course", "https://gt.co/course/", 30, 300, 4),
    row("forex course", "https://gt.co/blog/course-review/", 2, 120, 8),
    row("tiny search", "https://gt.co/a/", 0, 30, 9),
    row("tiny search", "https://gt.co/b/", 0, 30, 9),
    row("ghosttraders login", "https://gt.co/login/", 50, 300, 1),
    row("ghosttraders login", "https://gt.co/account/", 20, 200, 2),
  ];
  const groups = findCannibalisation(rows, {
    brandTerms: ["ghosttraders"],
    minImpressions: 100,
    minShare: 0.1,
  });

  it("finds searches split between pages, biggest split first", () => {
    assert.deepEqual(
      groups.map((g) => g.query),
      ["lot size calculator", "forex course"],
    );
  });
  it("picks the page with the most clicks as the main page and drops tiny shares", () => {
    const lot = groups[0]!;
    assert.equal(lot.pages.length, 2);
    assert.equal(lot.pages[0]!.page, "https://gt.co/lot-size/");
    assert.equal(lot.pages[0]!.main, true);
    assert.equal(lot.splitImpressions, 600);
    assert.equal(lot.severity, "high");
  });
  it("treats #section links as the same page and skips brand and small searches", () => {
    assert.equal(normalisePage("https://gt.co/pip/#example"), "https://gt.co/pip/");
    assert.equal(
      groups.some((g) => g.query === "what is a pip"),
      false,
    );
    assert.equal(
      groups.some((g) => g.query === "ghosttraders login"),
      false,
    );
    assert.equal(
      groups.some((g) => g.query === "tiny search"),
      false,
    );
  });
  it("rates a smaller split as some overlap", () => {
    assert.equal(groups.find((g) => g.query === "forex course")?.severity, "medium");
  });
});

describe("intent aware verdicts", () => {
  const base = (
    pages: Array<Partial<import("./cannibalisation").CompetingPage>>,
    swaps: number | null = 0,
  ) => ({
    query: "order block",
    impressions: 1000,
    clicks: 50,
    splitImpressions: 400,
    severity: "high" as const,
    swaps,
    pages: pages.map((p, i) => ({
      page: `https://gt.co/${i}/`,
      clicks: 10,
      impressions: 500,
      position: 5,
      share: 0.5,
      main: i === 0,
      ...p,
    })),
  });
  const serp = (prefix: string, shared: number) =>
    Array.from({ length: 10 }, (_, i) =>
      i < shared ? `https://www.site${i}.com/page/` : `https://${prefix}${i}.com/`,
    );

  it("leaves pages that answer different questions alone (order block case)", () => {
    const g = base([
      { mainQuery: "what is an order block" },
      { mainQuery: "how to trade order blocks" },
    ]);
    const serps = new Map([
      ["what is an order block", serp("a", 2)],
      ["how to trade order blocks", serp("b", 2)],
    ]);
    const v = judge(g, serps);
    assert.equal(v.verdict, "different");
    assert.equal(v.overlap, 2);
    assert.match(v.reason, /different question/);
  });
  it("flags pages when Google's results overlap by 4 or more", () => {
    const g = base([
      { mainQuery: "lot size calculator" },
      { mainQuery: "position size calculator" },
    ]);
    const serps = new Map([
      ["lot size calculator", serp("a", 4)],
      ["position size calculator", serp("b", 4)],
    ]);
    assert.equal(judge(g, serps).verdict, "competing");
  });
  it("flags pages that share a main search, or that Google keeps swapping", () => {
    assert.equal(
      judge(base([{ mainQuery: "forex course" }, { mainQuery: "Forex Course" }]), new Map())
        .verdict,
      "competing",
    );
    const swapped = judge(base([{ mainQuery: "a" }, { mainQuery: "b" }], 5), new Map());
    assert.equal(swapped.verdict, "competing");
    assert.match(swapped.reason, /5 times/);
  });
  it("marks a page below position 20 as not competing", () => {
    const v = judge(base([{ mainQuery: "a" }, { mainQuery: "b", position: 34 }]), new Map());
    assert.equal(v.verdict, "low");
    assert.match(v.reason, /position 34/);
  });
  it("waits when Google's results are not compared yet", () => {
    const g = base([{ mainQuery: "a" }, { mainQuery: "b" }]);
    assert.equal(judge(g, new Map()).verdict, "watch");
    assert.deepEqual(searchesToCompare([g]), ["a", "b"]);
  });
  it("counts the days Google changed its first page", () => {
    const swaps = countSwaps([
      { date: "2026-11-01", query: "q", page: "https://gt.co/a/", position: 3 },
      { date: "2026-11-01", query: "q", page: "https://gt.co/b/", position: 5 },
      { date: "2026-11-02", query: "q", page: "https://gt.co/b/", position: 2 },
      { date: "2026-11-03", query: "q", page: "https://gt.co/a/#x", position: 1 },
      { date: "2026-11-04", query: "q", page: "https://gt.co/a/", position: 1 },
    ]);
    assert.equal(swaps.get("q"), 2);
  });
  it("finds each page's main search, skipping brand searches", () => {
    const m = mainQueries(
      [
        row("ghosttraders", "https://gt.co/a/", 90, 900, 1),
        row("order block", "https://gt.co/a/", 10, 400, 4),
        row("what is an order block", "https://gt.co/a/", 30, 300, 2),
      ],
      ["ghosttraders"],
    );
    assert.equal(m.get("https://gt.co/a/"), "what is an order block");
  });
  it("compares URLs without scheme, www or trailing slash", () => {
    assert.equal(urlKey("https://www.Site.com/a/"), urlKey("http://site.com/a"));
    assert.equal(resultOverlap(["https://a.com/"], ["https://a.com/"]), null);
  });
});

describe("results saved before intent was read", () => {
  it("wait for the next check instead of all reading as competing", () => {
    const g = findCannibalisation(
      [
        row("lot size", "https://gt.co/a/", 50, 900, 3),
        row("lot size", "https://gt.co/b/", 5, 500, 7),
      ],
      { brandTerms: [], minImpressions: 100, minShare: 0.1 },
    )[0]!;
    assert.equal(judge(g, new Map()).verdict, "watch");
  });
});
