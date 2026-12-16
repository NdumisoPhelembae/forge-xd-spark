// The admin's app findings: plain lines only when there is something to say.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appInsights, change, type AppAnalytics } from "./app-analytics.server";

function base(): Omit<AppAnalytics, "insights"> {
  return {
    days: 30,
    from: "2026-11-15",
    to: "2026-12-14",
    hasData: true,
    totals: {
      users: 40,
      newUsers: 30,
      returningUsers: 10,
      sessions: 60,
      audits: 100,
      failed: 20,
      emailed: 5,
      shared: 10,
      pdfs: 5,
      showcase: 12,
      siteClicks: 8,
      avgScore: 61,
    },
    previous: { users: 20, newUsers: 15, audits: 50, siteClicks: 4 },
    active: { today: 3, week: 12, month: 40 },
    daily: [],
    sources: [
      { key: "url", value: 60 },
      { key: "paste", value: 40 },
    ],
    contentTypes: [],
    bands: [{ key: "too_short", value: 30 }],
    failedBySource: [{ key: "url", value: 20 }],
    fileTypes: [],
    sitePages: [{ key: "/services/seo-content-strategy", value: 5 }],
    siteFrom: [],
    showcaseFrom: [],
    platforms: [],
    versions: [],
    countries: [],
    languages: [],
    weekdays: [],
    hours: [],
    loyalty: [],
    speed: { audits: 60, avgFetchMs: 1800, avgAuditMs: 300, slow: 4 },
    failReasons: [{ key: "timeout", value: 12 }],
    crashes: { crashes: 0, errors: 0, people: 0, groups: [] },
  };
}

describe("appInsights", () => {
  it("names growth, failed URL checks, short content and the top page", () => {
    const lines = appInsights(base());
    assert.ok(lines.some((l) => l.includes("More people") && l.includes("+100%")));
    assert.ok(lines.some((l) => l.includes("25% of URL checks failed")));
    assert.ok(lines.some((l) => l.includes("30% of audits were too short")));
    assert.ok(lines.some((l) => l.includes("/services/seo-content-strategy")));
    assert.ok(lines.length <= 5);
  });

  it("puts crashes first when the app closed unexpectedly", () => {
    const a = base();
    a.crashes.crashes = 3;
    const lines = appInsights(a);
    assert.match(lines[0] ?? "", /closed unexpectedly 3 times/);
    assert.ok(lines.length <= 5);
  });

  it("says nothing with no users", () => {
    const a = base();
    a.totals.users = 0;
    assert.deepEqual(appInsights(a), []);
  });
});

describe("change", () => {
  it("gives a percent, or null with nothing before", () => {
    assert.equal(change(15, 10), 50);
    assert.equal(change(5, 0), null);
  });
});
