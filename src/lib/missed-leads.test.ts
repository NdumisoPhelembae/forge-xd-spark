import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatLeads, missedLeads, pathOf, type LeadSource } from "./missed-leads";
import type { ScoredRow } from "./visibility-gap";

const row = (query: string, missedClicks: number): ScoredRow => ({
  query,
  clicks: 10,
  impressions: 1000,
  ctr: 0.01,
  position: 2,
  expectedCtr: 0.15,
  missedClicks,
  status: missedClicks > 0 ? "underperforming" : "on-track",
  placeholder: false,
});

const source = (over: Partial<LeadSource> = {}): LeadSource => ({
  start: "2026-11-01",
  end: "2026-11-28",
  sessions: 1000,
  keyEvents: 20,
  propertyKeyEvents: 50,
  pages: [
    { page: "/forex-course/", sessions: 200, keyEvents: 10 },
    { page: "/tiny", sessions: 5, keyEvents: 5 },
  ],
  ...over,
});

describe("missed leads", () => {
  it("normalises page addresses to Analytics paths", () => {
    assert.equal(pathOf("https://example.com/forex-course/?utm=x"), "/forex-course");
    assert.equal(pathOf("https://example.com/"), "/");
    assert.equal(pathOf("/blog/"), "/blog");
  });

  it("uses the ranking page's own rate, or the site rate for thin pages", () => {
    const result = missedLeads(
      [row("Forex Course", 300), row("tiny page", 300), row("unknown", 300), row("fine", 0)],
      3,
      source(),
      {
        "forex course": "https://example.com/forex-course",
        "tiny page": "https://example.com/tiny/",
      },
    );
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    // Page rate 5%: 300 missed clicks over 3 months is 5 leads a month.
    assert.deepEqual(result.byKeyword["forex course"], {
      leads: 5,
      rate: 0.05,
      page: "/forex-course",
    });
    // Site rate 2% for the thin page and the unmapped keyword: 2 a month each.
    assert.equal(result.byKeyword["tiny page"]?.page, null);
    assert.equal(result.byKeyword["tiny page"]?.leads, 2);
    assert.equal(result.byKeyword["unknown"]?.leads, 2);
    assert.equal(result.byKeyword["fine"], undefined);
    assert.equal(result.perMonth, 9);
    assert.equal(result.fromPage, 1);
    assert.equal(result.siteRate, 0.02);
  });

  it("says when no key events are set up or visits are too few", () => {
    assert.equal(
      missedLeads([row("a", 10)], 1, source({ propertyKeyEvents: 0 })).status,
      "no_key_events",
    );
    assert.equal(missedLeads([row("a", 10)], 1, source({ sessions: 12 })).status, "few_visits");
  });

  it("caps a page's rate at one lead per visit", () => {
    const result = missedLeads([row("a", 10)], 1, source({ keyEvents: 5000 }));
    assert.equal(result.status === "ok" && result.siteRate, 1);
  });

  it("formats small and large numbers for people", () => {
    assert.equal(formatLeads(0.04), "under 0.1");
    assert.equal(formatLeads(2), "2");
    assert.equal(formatLeads(2.35), "2.4");
    assert.equal(formatLeads(1234.4), "1,234");
  });
});
