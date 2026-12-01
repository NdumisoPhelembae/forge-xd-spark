import { test } from "node:test";
import assert from "node:assert/strict";
import { briefMarkdown, buildBrief, readPage } from "./content-brief";

test("reads headings and main text, skipping navigation and scripts", () => {
  const r = readPage(
    `<html><head><title>Order blocks &amp; more</title><script>var a=1</script></head><body>
     <nav><h2>Menu</h2></nav><main><h2>What is an order block?</h2><p>${"word ".repeat(300)}</p>
     <h3>How to trade order blocks</h3><p>${"more ".repeat(200)}</p></main><footer><h2>Footer</h2></footer></body></html>`,
  );
  assert.equal(r.title, "Order blocks & more");
  assert.deepEqual(r.headings, ["What is an order block?", "How to trade order blocks"]);
  assert.ok(r.wordCount >= 500 && r.wordCount < 520);
});

test("builds a brief from the ranking pages", () => {
  const page = (rank: number, headings: string[], wordCount: number) => ({
    rank,
    url: `https://site${rank}.com/x`,
    domain: `site${rank}.com`,
    title: `Page ${rank}`,
    headings,
    wordCount,
  });
  const b = buildBrief({
    keyword: "order block trading",
    country: "South Africa",
    pages: [
      page(
        1,
        ["What is an order block", "How to trade order blocks", "Order block vs breaker"],
        1800,
      ),
      page(2, ["What is an order block?", "Trading order blocks step by step"], 1500),
      page(3, ["What are order blocks", "Risk management"], 1200),
    ],
    features: {
      aiOverview: true,
      aiCited: ["fluxcharts.com"],
      snippet: null,
      peopleAlsoAsk: true,
      ads: false,
      video: false,
      localPack: false,
      questions: ["What is an order block?", "Is order block trading profitable?"],
    },
    yourPage: { url: "https://ghosttraders.co/order-blocks", position: 12 },
    links: [{ from: "https://ghosttraders.co/smc", title: "Smart money" }],
    now: new Date("2026-12-01T00:00:00Z"),
  });
  assert.equal(b.intent, "Informational");
  assert.equal(b.mustCover[0], "What is an order block");
  assert.ok(b.fewCover.includes("Risk management"));
  assert.deepEqual(b.unanswered, ["Is order block trading profitable?"]);
  assert.equal(b.wordTarget.typical, 1500);
  assert.equal(b.wordTarget.min, 1200);
  const md = briefMarkdown(b);
  assert.match(md, /Update it rather than writing a new page/);
  assert.match(md, /citing fluxcharts.com/);
  assert.ok(!/—/.test(md));
});
