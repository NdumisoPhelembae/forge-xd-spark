// The admin's app findings: plain lines only when there is something to say.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appInsights,
  auditsPerPersonOf,
  change,
  crashFree,
  funnelOf,
  percentile,
  retentionOf,
  systemName,
  type AppAnalytics,
} from "./app-analytics.server";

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
      runAgain: 6,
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
    speed: {
      audits: 60,
      avgFetchMs: 1800,
      avgAuditMs: 300,
      p50FetchMs: 1200,
      p95FetchMs: 6100,
      p50AuditMs: 250,
      p95AuditMs: 700,
      slow: 4,
    },
    failReasons: [{ key: "timeout", value: 12 }],
    crashes: {
      crashes: 0,
      errors: 0,
      people: 0,
      sessions: 60,
      crashedSessions: 0,
      crashFreeSessions: 100,
      bySystem: [],
      groups: [],
    },
    funnel: { opened: 40, audited: 36, engaged: 20, tappedThrough: 8 },
    auditsPerPerson: { buckets: [], average: 2.5, median: 2 },
    retention: {
      day7: { people: 10, returned: 3, rate: 30 },
      day30: { people: 0, returned: 0, rate: null },
    },
    emailedReports: { sent: 5, opened: 4, views: 9 },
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

  it("no longer talks about drafts, since the app checks live URLs only", () => {
    assert.ok(appInsights(base()).every((l) => !l.includes("draft")));
  });

  it("flags when few people who open the app run an audit", () => {
    const a = base();
    a.funnel = { opened: 40, audited: 12, engaged: 5, tappedThrough: 1 };
    a.previous.users = 40;
    assert.ok(appInsights(a).some((l) => l.includes("Only 30% of people who opened the app")));
  });

  it("flags crash free visits under 99%", () => {
    const a = base();
    a.previous.users = 40;
    a.sitePages = [];
    a.crashes.crashFreeSessions = 97.5;
    assert.ok(appInsights(a).some((l) => l.includes("97.5% of visits were crash free")));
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

describe("percentile", () => {
  it("gives the nearest rank median and P95", () => {
    const list = [5, 1, 4, 2, 3];
    assert.equal(percentile(list, 50), 3);
    assert.equal(percentile(list, 95), 5);
    assert.equal(percentile([10, 20], 50), 10);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    assert.equal(percentile(hundred, 95), 95);
    assert.equal(percentile([], 50), null);
  });

  it("does not change the list it was given", () => {
    const list = [3, 1, 2];
    percentile(list, 50);
    assert.deepEqual(list, [3, 1, 2]);
  });
});

describe("funnelOf", () => {
  it("counts installs at each step", () => {
    const f = funnelOf([
      { audits: 0, exports: 0, tapped: 0 },
      { audits: 1, exports: 0, tapped: 0 },
      { audits: 1, exports: 1, tapped: 0 },
      { audits: 3, exports: 0, tapped: 2 },
    ]);
    assert.deepEqual(f, { opened: 4, audited: 3, engaged: 2, tappedThrough: 1 });
  });
});

describe("auditsPerPersonOf", () => {
  it("buckets installs and gives the average and median", () => {
    const p = auditsPerPersonOf(
      [0, 1, 1, 3, 4, 9, 20].map((audits) => ({ audits, exports: 0, tapped: 0 })),
    );
    assert.deepEqual(
      p.buckets.map((b) => b.value),
      [1, 2, 2, 1, 1],
    );
    assert.equal(p.average, 5.4);
    assert.equal(p.median, 3);
  });

  it("gives empty buckets and no average with nobody", () => {
    const p = auditsPerPersonOf([]);
    assert.ok(p.buckets.every((b) => b.value === 0));
    assert.equal(p.average, null);
    assert.equal(p.median, null);
  });
});

describe("retentionOf and crashFree", () => {
  it("gives a whole percent, or null when nobody is old enough", () => {
    assert.deepEqual(retentionOf(8, 2), { people: 8, returned: 2, rate: 25 });
    assert.equal(retentionOf(0, 0).rate, null);
  });

  it("gives crash free visits to one decimal", () => {
    assert.equal(crashFree(200, 3), 98.5);
    assert.equal(crashFree(50, 0), 100);
    assert.equal(crashFree(0, 0), null);
  });
});

describe("systemName", () => {
  it("names the phone system and version", () => {
    assert.equal(systemName("android", "14"), "Android 14");
    assert.equal(systemName("ios", "18.1"), "iPhone 18.1");
    assert.equal(systemName("android", null), "Android, version unknown");
  });
});
