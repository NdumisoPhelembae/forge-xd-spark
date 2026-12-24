import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatLeads, formatRate, missedLeads, pathOf, type LeadSource } from "./missed-leads";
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
  sopCtr: 0.15,
  marketMissed: missedClicks,
  siteCtr: null,
  siteMissed: missedClicks,
  siteFallback: true,
  verdict: missedClicks > 0 ? "below_market" : "healthy",
  question: false,
  aiAnswer: null,
  aiCited: null,
  friction: null,
  serpRank: null,
});

const source = (over: Partial<LeadSource> = {}): LeadSource => ({
  start: "2026-11-01",
  end: "2026-11-28",
  sessions: 1000,
  keySessions: 20,
  propertyKeyEvents: 50,
  keyEventNames: ["purchase", "sign_up"],
  pages: [
    { page: "/forex-course/", sessions: 200, keySessions: 10 },
    { page: "/tiny", sessions: 5, keySessions: 5 },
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

  it("hides leads when key events fire on most visits", () => {
    const result = missedLeads([row("a", 10)], 1, source({ keySessions: 990 }));
    assert.equal(result.status, "suspect");
    assert.deepEqual(result.keyEventNames, ["purchase", "sign_up"]);
  });

  it("counts keywords whose ranking page is known", () => {
    const none = missedLeads([row("a", 10)], 1, source());
    assert.equal(none.status === "ok" && none.mapped, 0);
  });

  it("formats small and large numbers for people", () => {
    assert.equal(formatLeads(0.04), "under 0.1");
    assert.equal(formatLeads(2), "2");
    assert.equal(formatLeads(2.35), "2.4");
    assert.equal(formatLeads(1234.4), "1,234");
    assert.equal(formatRate(0.021), "2.1%");
    assert.equal(formatRate(0.0004), "0.04%");
  });
});

it("leadRates and leadsAt price any clicks with the page's own rate", async () => {
  const { leadRates, leadsAt } = await import("./missed-leads");
  const source = {
    start: "2026-11-01",
    end: "2026-11-28",
    sessions: 1000,
    keySessions: 20,
    pages: [
      { page: "/pricing/", sessions: 100, keySessions: 10 },
      { page: "/blog", sessions: 10, keySessions: 5 },
    ],
    propertyKeyEvents: 50,
  };
  const rates = leadRates(source)!;
  assert.equal(rates.siteRate, 0.02);
  assert.equal(rates.pages["/pricing"], 0.1);
  assert.equal(rates.pages["/blog"], undefined, "too few visits for its own rate");
  assert.equal(leadsAt(rates, "https://x.com/pricing", 50), 5);
  assert.equal(leadsAt(rates, "/blog", 50), 1);
  assert.equal(leadsAt(rates, null, 300), 6);
  assert.equal(leadRates({ ...source, keySessions: 900 }), null, "suspect rate");
  assert.equal(leadRates({ ...source, propertyKeyEvents: 0 }), null);
});
