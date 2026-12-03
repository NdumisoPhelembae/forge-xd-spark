import { test } from "node:test";
import assert from "node:assert/strict";
import { updateProfile, type ProfileUpdate } from "./update-profile";
import {
  competitorMoves,
  sectionOf,
  seasonalChange,
  splitOf,
  updateWindows,
  type UpdateImpact,
} from "./google-updates";

const windows = updateWindows("2026-03-01", "2026-12-01")!;

function impact(
  clicksBefore: number,
  clicksAfter: number,
  extra: Partial<UpdateImpact> = {},
): UpdateImpact {
  return {
    windows,
    before: { clicks: clicksBefore, impressions: clicksBefore * 20, ctr: 0.05, position: 9 },
    after: { clicks: clicksAfter, impressions: clicksAfter * 20, ctr: 0.05, position: 9 },
    brand: { before: 100, after: 100 },
    nonBrand: { before: clicksBefore - 100, after: clicksAfter - 100 },
    pagesUp: [],
    pagesDown: [],
    searchesUp: [],
    searchesDown: [],
    newPages: 0,
    lostPages: 0,
    ai: null,
    sections: [],
    lostList: [],
    wonList: [],
    ...extra,
  };
}

const u = (
  id: string,
  kind: ProfileUpdate["kind"],
  begin: string,
  i: UpdateImpact | null,
): ProfileUpdate => ({
  id,
  title: `${id} ${kind} update`,
  kind,
  begin,
  end: null,
  impact: i,
});

test("sections are the first folder", () => {
  assert.equal(sectionOf("https://a.co/blog/lot-size"), "/blog/");
  assert.equal(sectionOf("https://a.co/pricing"), "/");
  assert.equal(sectionOf("https://a.co/"), "/");
});

test("the profile: record, kinds with advice, sections, pages at risk, brand shield", () => {
  const updates = [
    u(
      "A",
      "core",
      "2026-03-01",
      impact(1000, 1200, {
        sections: [{ item: "/blog/", before: 500, after: 700 }],
        wonList: ["https://a.co/blog/x"],
      }),
    ),
    u(
      "B",
      "core",
      "2026-06-01",
      impact(1000, 1100, {
        sections: [{ item: "/blog/", before: 500, after: 600 }],
        wonList: ["https://a.co/blog/x"],
      }),
    ),
    u(
      "C",
      "spam",
      "2026-08-01",
      impact(1000, 800, {
        sections: [{ item: "/blog/", before: 500, after: 520 }],
        lostList: ["https://a.co/tools/y"],
      }),
    ),
    u("D", "spam", "2026-10-01", impact(1000, 850, { lostList: ["https://a.co/tools/y"] })),
    u("E", "core", "2025-01-01", impact(1000, 100)), // before the period
    u("F", "core", "2026-11-20", null), // not measured yet
  ];
  const p = updateProfile(updates, [], "2026-01-01", "Last 12 months");
  assert.equal(p.measured, 4);
  assert.deepEqual([p.gained, p.lost, p.held], [2, 2, 0]);
  assert.equal(
    p.record,
    "Last 12 months: 4 Google updates measured. You gained in 2 and lost in 2.",
  );
  assert.deepEqual(p.extremes, [
    "Biggest gain: the A core update, about +109 clicks a month.",
    "Biggest loss: the C spam update, about -109 clicks a month.",
  ]);
  const core = p.byKind.find((k) => k.kind === "core")!;
  assert.equal(
    core.sentence,
    "Core updates have helped you every time (typical change +15% clicks).",
  );
  assert.equal(core.advice, null);
  const spam = p.byKind.find((k) => k.kind === "spam")!;
  assert.equal(
    spam.sentence,
    "Spam updates have hurt you every time (typical change -17% clicks).",
  );
  assert.match(spam.advice ?? "", /link schemes/);
  assert.deepEqual(
    p.sections.map((s) => s.sentence),
    ["The /blog/ section gained in 2 of 3 updates."],
  );
  assert.deepEqual(
    p.atRisk.map((r) => [r.page, r.times]),
    [["https://a.co/tools/y", 2]],
  );
  assert.deepEqual(
    p.boosted.map((r) => r.page),
    ["https://a.co/blog/x"],
  );
  assert.match(p.brandShield ?? "", /^Brand searches held through all 2 updates/);
});

test("recovery counts weeks until clicks are back", () => {
  const i = impact(5600, 4000); // 56 days: 700 a week before
  const weeks = [
    { start: "2026-03-02", clicks: 500, impressions: 0 },
    { start: "2026-03-09", clicks: 600, impressions: 0 },
    { start: "2026-03-16", clicks: 690, impressions: 0 },
  ];
  const p = updateProfile([u("M", "core", "2026-03-01", i)], weeks, "2026-01-01", "x");
  assert.equal(p.recovery[0]?.weeks, 3);
  assert.match(p.recovery[0]?.sentence ?? "", /dropped 29% and took 3 weeks to get back/);
});

test("season: the change against the same weeks a year earlier", () => {
  // Clicks +20% this time, but the same weeks last year went +25%: about 4% below the season.
  const s = seasonalChange({ ...impact(1000, 1200), lastYear: { before: 800, after: 1000 } });
  assert.ok(Math.abs((s ?? 0) - -0.04) < 1e-9);
  assert.equal(seasonalChange({ ...impact(1000, 1200), lastYear: null }), null);
});

test("splits and competitor moves", () => {
  const s = splitOf(
    [{ key: "MOBILE", clicks: 70, impressions: 0, position: 0 }],
    [
      { key: "MOBILE", clicks: 50, impressions: 0, position: 0 },
      { key: "DESKTOP", clicks: 30, impressions: 0, position: 0 },
    ],
    3,
  );
  assert.deepEqual(s, [
    { item: "mobile", before: 70, after: 50 },
    { item: "desktop", before: 0, after: 30 },
  ]);
  const moves = competitorMoves([
    {
      before: { you: 5, competitors: [{ domain: "rival.com", rank: 3 }] },
      after: { you: 3, competitors: [{ domain: "rival.com", rank: 4 }] },
    },
    {
      before: { you: null, competitors: [{ domain: "rival.com", rank: 8 }] },
      after: { you: 12, competitors: [{ domain: "rival.com", rank: 2 }] },
    },
  ]);
  assert.deepEqual(moves, [
    { domain: "you", you: true, up: 2, down: 0, same: 0 },
    { domain: "rival.com", you: false, up: 1, down: 1, same: 0 },
  ]);
});
