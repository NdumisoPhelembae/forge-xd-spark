import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanTitle, isDestination, suggestClusters, type InventoryPage } from "./cluster-suggest";

const P = (path: string, title: string, l: number[] = []): InventoryPage => ({
  u: `https://ghost.test${path}`,
  t: `${title} | Ghost`,
  l,
});

const pages: InventoryPage[] = [
  P("/", "Home"), // 0
  P("/courses/prop-firm-challenge/", "Prop Firm Challenge Course"), // 1
  P("/courses/forex-for-beginners/", "Forex Trading Course for Beginners"), // 2
  P("/how-much-does-a-prop-firm-challenge-cost/", "How much does a prop firm challenge cost?", [1]), // 3
  P("/ftmo-vs-the5ers/", "FTMO vs The5ers: which prop firm?", [1, 3]), // 4
  P("/best-prop-firms-south-africa/", "Best prop firms for South African traders", []), // 5
  P("/should-i-trade-forex-part-time/", "Should I trade forex part time?", [2]), // 6
  P("/forex-trading-journal-template/", "Forex trading journal template", [2]), // 7
  P("/privacy-policy/", "Privacy policy"), // 8
  P("/supply-and-demand-zones/", "Supply and demand zones explained"), // 9
  P("/supply-and-demand-entries/", "Supply and demand entry models"), // 10
  P("/supply-and-demand-mistakes/", "Supply and demand mistakes"), // 11
  P("/category/news/", "News"), // 12
];

describe("cluster suggestions", () => {
  it("spots pages that sell, not posts about cost", () => {
    assert.equal(isDestination(pages[1]!), true);
    assert.equal(isDestination(pages[3]!), false);
    assert.equal(
      isDestination(P("/hire-an-seo-agency-cost/", "How much does it cost to hire an SEO agency?")),
      false,
    );
    assert.equal(isDestination(P("/seo-services/", "SEO services that grow traffic")), true);
    assert.equal(cleanTitle("Prop firms – Ghost"), "Prop firms");
    // Posts about offers are articles, and LMS pages are never content.
    assert.equal(
      isDestination(
        P("/free-trading-course-with-certificate/", "Free Trading Course with Certificate"),
      ),
      false,
    );
    assert.equal(isDestination(P("/certificates/9536/", "")), false);
    assert.equal(isDestination(P("/mentorship/", "Forex Mentorship")), true);
    assert.equal(
      isDestination(P("/mentorship/", "Forex Mentorship"), new Set(["ghost.test/mentorship"])),
      false,
      "marked as not an offer",
    );
  });

  it("groups articles around the offer they belong to", () => {
    const s = suggestClusters(
      pages,
      [
        {
          name: "Existing",
          destination: "https://ghost.test/x/",
          posts: ["https://ghost.test/ftmo-vs-the5ers/"],
        },
      ],
      "ghost.test",
    );
    const prop = s.clusters.find((c) => c.destination.includes("prop-firm-challenge"))!;
    assert.deepEqual(
      prop.posts.map((p) => [p.url.split("/")[3], p.type]),
      [
        ["how-much-does-a-prop-firm-challenge-cost", "Cost"],
        ["ftmo-vs-the5ers", "Comparison"],
        ["best-prop-firms-south-africa", "Listicle"],
      ],
    );
    assert.equal(prop.posts.find((p) => p.url.includes("ftmo"))?.inCluster, "Existing");
    assert.deepEqual(prop.missing, ["Question", "Examples", "Template"]);
    const forex = s.clusters.find((c) => c.destination.includes("forex-for-beginners"))!;
    assert.deepEqual(forex.posts.map((p) => p.type).sort(), ["Question", "Template"]);
    assert.equal(s.topicsWithoutDestination[0]?.topic, "supply");
    assert.equal(s.topicsWithoutDestination[0]?.posts.length, 3);
    assert.ok(!JSON.stringify(s).includes("privacy-policy"));
  });
});
