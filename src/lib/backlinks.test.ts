import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isBroken,
  kindsFor,
  outreachList,
  parseBulkDomains,
  parseDomains,
  parseGap,
  parsePages,
  parseSummary,
  parseTimeseries,
  suggestRedirect,
} from "./backlinks";

describe("backlinks: plans", () => {
  it("gives Starter the profile and broken pages, Pro the gap too, Free nothing", () => {
    assert.deepEqual(kindsFor("free"), []);
    assert.deepEqual(kindsFor("starter"), ["summary", "timeseries", "new", "lost", "pages"]);
    assert.ok(kindsFor("pro").includes("gap"));
    assert.ok(kindsFor("agency").includes("gap"));
  });
});

describe("backlinks: reading results", () => {
  it("reads the summary", () => {
    assert.deepEqual(
      parseSummary({
        backlinks: 5400,
        referring_domains: 320,
        referring_domains_nofollow: 80,
        rank: 210,
        backlinks_spam_score: 12,
        broken_backlinks: 40,
        broken_pages: 6,
      }),
      {
        backlinks: 5400,
        referringDomains: 320,
        referringDomainsNofollow: 80,
        rank: 210,
        spamScore: 12,
        brokenBacklinks: 40,
        brokenPages: 6,
      },
    );
    assert.equal(parseSummary(null), null);
  });
  it("reads weeks oldest first and drops bad dates", () => {
    const w = parseTimeseries({
      items: [
        { date: "2026-11-29 00:00:00 +00:00", new_referring_domains: 3, lost_referring_domains: 1 },
        { date: "2026-11-22 00:00:00 +00:00", new_referring_domains: 2, lost_referring_domains: 0 },
        { date: "bad" },
      ],
    });
    assert.deepEqual(
      w.map((x) => [x.date, x.newDomains, x.lostDomains]),
      [
        ["2026-11-22", 2, 0],
        ["2026-11-29", 3, 1],
      ],
    );
  });
  it("reads linking domains, pages and bulk counts", () => {
    const d = parseDomains({
      items: [
        {
          domain: "babypips.com",
          rank: 600,
          backlinks: 4,
          first_seen: "2026-11-20 10:00:00 +00:00",
          lost_date: null,
        },
      ],
    });
    assert.equal(d[0]!.firstSeen, "2026-11-20");
    assert.equal(d[0]!.lostDate, null);
    const p = parsePages({
      items: [{ page: "https://gt.co/a/", page_summary: { referring_domains: 12, backlinks: 30 } }],
    });
    assert.deepEqual(p, [{ page: "https://gt.co/a/", referringDomains: 12, backlinks: 30 }]);
    assert.equal(
      parseBulkDomains({ items: [{ target: "https://gt.co/old/", referring_domains: 5 }] }).get(
        "https://gt.co/old/",
      ),
      5,
    );
  });
  it("reads the competitor gap and leaves likely spam out, strongest first", () => {
    const list = parseGap(
      {
        items: [
          {
            domain_intersection: {
              "1": { target: "weak.com", rank: 100, backlinks_spam_score: 5 },
              "2": { target: "weak.com", rank: 120 },
            },
          },
          {
            domain_intersection: {
              "1": { target: "spam.biz", rank: 400, backlinks_spam_score: 80 },
            },
          },
          {
            domain_intersection: {
              "1": { target: "strong.org", rank: 700, backlinks_spam_score: 2 },
            },
          },
        ],
      },
      2,
    );
    assert.deepEqual(
      outreachList(list).map((d) => [d.domain, d.rank]),
      [
        ["strong.org", 700],
        ["weak.com", 120],
      ],
    );
  });
});

describe("backlinks: broken pages", () => {
  it("treats 404, 410 and server errors as broken, redirects as fine", () => {
    assert.equal(isBroken(404), true);
    assert.equal(isBroken(410), true);
    assert.equal(isBroken(503), true);
    assert.equal(isBroken(301), false);
    assert.equal(isBroken(200), false);
  });
  it("suggests the live page sharing the most words, preferring pages that earn clicks", () => {
    const live = [
      { url: "https://gt.co/what-are-order-blocks-forex/", clicks: 120 },
      { url: "https://gt.co/order-blocks-guide/", clicks: 10 },
      { url: "https://gt.co/lot-size-calculator/", clicks: 300 },
    ];
    assert.equal(
      suggestRedirect("https://gt.co/order-blocks-forex-pdf/", live),
      "https://gt.co/what-are-order-blocks-forex/",
    );
    assert.equal(suggestRedirect("https://gt.co/contact-us/", live), null);
  });
});
