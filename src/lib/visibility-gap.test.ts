import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyse,
  brandFromUrl,
  cpcFor,
  cleanRow,
  expectedCtr,
  isBranded,
  monthsFromFilters,
  parseBrandTerms,
  parseCsv,
  parseQueriesCsv,
} from "./visibility-gap";

describe("expectedCtr (SOP-001 benchmarks)", () => {
  it("maps positions to the locked benchmarks", () => {
    assert.equal(expectedCtr(1), 0.28);
    assert.equal(expectedCtr(1.9), 0.28);
    assert.equal(expectedCtr(2), 0.15);
    assert.equal(expectedCtr(3.4), 0.11);
    assert.equal(expectedCtr(4.9), 0.08);
    assert.equal(expectedCtr(5), 0.06);
  });
  it("leaves positions beyond 5 out of scope", () => {
    assert.equal(expectedCtr(5.1), null);
    assert.equal(expectedCtr(12), null);
    assert.equal(expectedCtr(0), null);
  });
});

describe("analyse", () => {
  const rows = [
    { query: "seo audit tool", clicks: 20, impressions: 1000, ctr: 0.02, position: 2.4 },
    { query: "free seo checker", clicks: 50, impressions: 400, ctr: 0.125, position: 3.1 },
    { query: "seo agency south africa", clicks: 25, impressions: 1000, ctr: 0.025, position: 4.2 },
    { query: "forge xd", clicks: 100, impressions: 500, ctr: 0.2, position: 1.2 },
    { query: "what is seo", clicks: 1, impressions: 5000, ctr: 0.0002, position: 14 },
  ];
  const result = analyse(rows, { brandTerms: ["forgexd"], cpc: 2, months: 3 });

  it("computes missed clicks and sorts biggest gap first", () => {
    const fix = result.nonBranded.underperforming;
    assert.deepEqual(
      fix.map((r) => r.query),
      ["seo audit tool", "seo agency south africa"],
    );
    assert.equal(fix[0]!.missedClicks, 130); // (0.15 - 0.02) × 1000
    assert.equal(fix[1]!.missedClicks, 55); // (0.08 - 0.025) × 1000
    assert.equal(result.nonBranded.missedClicks, 185);
  });
  it("marks on track keywords and keeps them out of the fix list", () => {
    const onTrack = result.nonBranded.scored.find((r) => r.query === "free seo checker");
    assert.equal(onTrack?.status, "on-track");
    assert.equal(onTrack?.missedClicks, 0);
  });
  it("separates branded queries, ignoring spaces", () => {
    assert.equal(result.branded.scored.length, 1);
    assert.equal(result.branded.scored[0]!.query, "forge xd");
  });
  it("excludes positions past 5 and flags the 2.5% placeholder", () => {
    assert.equal(result.outOfScope, 1);
    assert.equal(result.placeholders, 1);
  });
  it("lists keywords from the minimum impressions up, keeping the rest in the totals", () => {
    const listed = analyse(rows, {
      brandTerms: ["forgexd"],
      cpc: 2,
      months: 3,
      minImpressions: 1000,
    });
    assert.deepEqual(
      listed.nonBranded.underperforming.map((r) => r.query),
      ["seo audit tool", "seo agency south africa"],
    );
    const strict = analyse(rows, {
      brandTerms: ["forgexd"],
      cpc: 2,
      months: 3,
      minImpressions: 1001,
    });
    assert.equal(strict.nonBranded.underperforming.length, 0);
    assert.equal(strict.nonBranded.belowMinimum, 2);
    assert.equal(strict.nonBranded.missedClicks, 185);
    assert.equal(strict.missedClicksPerMonth, 62);
  });
  it("counts queries that were not stored in the total", () => {
    const trimmed = analyse(rows.slice(0, 4), {
      brandTerms: [],
      cpc: 0,
      months: 3,
      totalQueries: 900,
    });
    assert.equal(trimmed.totalQueries, 900);
    assert.equal(trimmed.outOfScope, 896);
  });
  it("turns missed clicks into monthly numbers and ad value", () => {
    assert.equal(result.missedClicksPerMonth, 62); // 185 / 3
    assert.equal(result.adValuePerMonth, 124);
    assert.equal(result.fewKeywords, true);
  });
});

describe("parsing", () => {
  it("parses quoted CSV with commas and escaped quotes", () => {
    const table = parseCsv('a,b\n"x, y","say ""hi"""\r\n');
    assert.deepEqual(table, [
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });
  it("reads a Search Console Queries.csv", () => {
    const csv =
      "\uFEFFTop queries,Clicks,Impressions,CTR,Position\n" +
      'seo audit,12,"1,234",0.97%,3.4\n' +
      '"seo, tools",5,200,2.5%,4\n';
    const rows = parseQueriesCsv(csv);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      query: "seo audit",
      clicks: 12,
      impressions: 1234,
      ctr: 0.0097,
      position: 3.4,
    });
    assert.equal(rows[1]!.query, "seo, tools");
  });
  it("handles comma decimals and semicolon files", () => {
    const rows = parseQueriesCsv("Query;Clicks;Impressions;CTR;Position\nseo;3;100;3,5%;2,1\n");
    assert.equal(rows[0]!.ctr, 0.035);
    assert.equal(rows[0]!.position, 2.1);
  });
  it("rejects the Pages export with a clear message", () => {
    assert.throws(
      () => parseQueriesCsv("Top pages,Clicks,Impressions,CTR,Position\nhttps://x.com/,1,2,3%,4\n"),
      /Pages export/,
    );
  });
  it("reads the date range from Filters.csv", () => {
    assert.equal(monthsFromFilters("Filter,Value\nDate,Last 3 months\n"), 3);
    assert.equal(monthsFromFilters("Filter,Value\nDate,Last 28 days\n"), 1);
    assert.equal(monthsFromFilters("Filter,Value\nSearch type,Web\n"), null);
  });
  it("cleans brand terms and domains", () => {
    assert.deepEqual(parseBrandTerms("ForgeXD, forge xd, , XD Studio"), ["ForgeXD", "XD Studio"]);
    assert.equal(brandFromUrl("https://www.forgexd.co.za/tools"), "forgexd");
    assert.equal(isBranded("ForgeXD pricing", ["forgexd"]), true);
    assert.equal(isBranded("seo pricing", ["forgexd"]), false);
  });
  it("rejects bad rows from the browser", () => {
    assert.equal(cleanRow({ query: "x", clicks: 1, impressions: 2, ctr: 5, position: 1 }), null);
    assert.equal(cleanRow({ query: "", clicks: 1, impressions: 2, ctr: 0.1, position: 1 }), null);
    assert.ok(cleanRow({ query: "x", clicks: 1, impressions: 2, ctr: 0.1, position: 1 }));
  });
});

describe("analyse with Google Ads cost per click (Agency)", () => {
  const rows = [
    // Expected 15%, actual 2%: 130 missed clicks over 3 months.
    { query: "SEO Audit Tool", clicks: 20, impressions: 1000, ctr: 0.02, position: 2.4 },
    // Expected 8%, actual 2.5%: 55 missed clicks.
    { query: "seo agency south africa", clicks: 25, impressions: 1000, ctr: 0.025, position: 4.2 },
  ];
  const settings = { brandTerms: [], cpc: 1, months: 1 };

  it("prices each keyword with its own cost per click, and the rest with the average", () => {
    const a = analyse(rows, settings, { "seo audit tool": 4 });
    // 130 × $4 + 55 × $1 average.
    assert.equal(a.adValuePerMonth, 575);
    assert.equal(a.cpcFromAds, 1);
    assert.equal(a.hasCpc, true);
    assert.equal(cpcFor("SEO Audit Tool", settings, { "seo audit tool": 4 }), 4);
    assert.equal(cpcFor("other", settings, { "seo audit tool": 4 }), 1);
  });

  it("works with Google Ads prices and no typed average", () => {
    const a = analyse(rows, { ...settings, cpc: 0 }, { "seo audit tool": 2.5 });
    assert.equal(a.adValuePerMonth, 325);
    assert.equal(a.hasCpc, true);
  });

  it("matches the old single price result when no prices are known", () => {
    const a = analyse(rows, settings, {});
    assert.equal(a.adValuePerMonth, 185);
    assert.equal(a.cpcFromAds, 0);
    assert.equal(analyse(rows, { ...settings, cpc: 0 }).hasCpc, false);
  });
});
