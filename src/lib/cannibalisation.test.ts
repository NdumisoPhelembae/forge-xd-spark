import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findCannibalisation, normalisePage } from "./cannibalisation";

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
