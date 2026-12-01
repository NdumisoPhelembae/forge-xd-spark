import { test } from "node:test";
import assert from "node:assert/strict";
import { featureTags, parseFeatures } from "./serp-features";

test("reads the AI Overview, its sources and the other features", () => {
  const f = parseFeatures({
    items: [
      {
        type: "ai_overview",
        references: [{ domain: "www.fluxcharts.com" }],
        items: [{ references: [{ domain: "ghosttraders.co" }, { domain: "fluxcharts.com" }] }],
      },
      { type: "featured_snippet", domain: "www.babypips.com" },
      { type: "people_also_ask" },
      { type: "paid" },
      { type: "organic", domain: "x.com" },
    ],
  });
  assert.deepEqual(f.aiCited, ["fluxcharts.com", "ghosttraders.co"]);
  assert.equal(f.snippet, "babypips.com");
  assert.equal(f.peopleAlsoAsk, true);
  assert.equal(f.ads, true);
  assert.equal(f.video, false);
  const tags = featureTags(f, "https://www.ghosttraders.co");
  assert.equal(tags[0]!.label, "AI Overview cites you");
  assert.equal(tags[1]!.label, "Snippet: babypips.com");
});

test("an AI Overview without you names a tracked competitor it cites", () => {
  const f = parseFeatures({
    items: [{ type: "ai_overview", references: [{ domain: "fluxcharts.com" }] }],
  });
  const tags = featureTags(f, "ghosttraders.co", ["litefinance.org", "fluxcharts.com"]);
  assert.equal(tags[0]!.label, "AI Overview cites fluxcharts.com");
  assert.equal(tags[0]!.tone, "bad");
  assert.deepEqual(featureTags(parseFeatures({ items: [] }), "x.co"), []);
});
