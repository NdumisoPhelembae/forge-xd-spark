// AI visibility gap (24 December 2026): page level gaps from Search Console's
// AI data, and who the AI Overviews cite instead. Pure parts, no database.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { citationShare, pageGaps } from "./ai-gap.server";

describe("AI visibility gap", () => {
  it("finds strong pages AI answers skip, and pages AI shows but people rarely click", () => {
    const overall = [
      { page: "https://x.co/a", clicks: 300, impressions: 20000 },
      { page: "https://x.co/b", clicks: 100, impressions: 5000 },
      { page: "https://x.co/c", clicks: 5, impressions: 900 },
      { page: "https://x.co/d", clicks: 50, impressions: 3000 },
    ];
    const ai = [
      { page: "https://x.co/a", clicks: 1, impressions: 100 }, // 0.5% of its impressions
      { page: "https://x.co/b", clicks: 20, impressions: 1500 }, // well used
      { page: "https://x.co/d", clicks: 0, impressions: 800 }, // shown, never clicked
    ];
    const g = pageGaps(overall, ai);
    assert.deepEqual(
      g.missing.map((p) => p.page),
      ["https://x.co/a"],
      "c is under 1,000 impressions, b and d are used by AI",
    );
    assert.deepEqual(
      g.unclicked.map((p) => p.page),
      ["https://x.co/d"],
      "a has too few AI impressions to judge",
    );
    assert.deepEqual(g.totals, {
      clicks: 455,
      impressions: 28900,
      aiClicks: 21,
      aiImpressions: 2400,
    });
  });

  it("counts each cited site once per keyword, leaving the site itself out", () => {
    const share = citationShare(
      [
        { cited: ["www.rival.com", "rival.com", "other.org"] },
        { cited: ["rival.com", "blog.x.co"] },
        { cited: ["other.org", "third.net"] },
      ],
      "x.co",
    );
    assert.deepEqual(share, [
      { domain: "other.org", keywords: 2 },
      { domain: "rival.com", keywords: 2 },
      { domain: "third.net", keywords: 1 },
    ]);
  });
});
