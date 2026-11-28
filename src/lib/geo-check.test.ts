import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { analyseGeo, cleanGeoResult, ratingFor } from "./geo-check";
import { metaDescriptionFromHtml } from "./server/geo.server";

const doc = (html: string) => new JSDOM(html).window.document;
const byId = (result: ReturnType<typeof analyseGeo>, id: string) =>
  result.groups.flatMap((g) => g.checks).find((c) => c.id === id)!;

const STRONG = `<!doctype html><html><head>
<title>What Is a Lot Size in Forex | GhostTraders</title>
<meta name="description" content="A lot size in forex is the number of currency units you trade. See how 0.01, 0.1 and 1 lots work in dollars, with examples from our students.">
<meta property="og:title" content="What Is a Lot Size in Forex">
<meta property="og:description" content="Lot sizes explained with examples.">
<meta property="og:url" content="https://ghosttraders.co/lot-size/">
<meta property="og:image" content="https://ghosttraders.co/lot.png">
<meta property="og:site_name" content="GhostTraders">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"GhostTraders"},{"@type":"BlogPosting","headline":"What Is a Lot Size","author":{"@type":"Person","name":"Ndumiso"},"datePublished":"2026-01-10"}]}</script>
</head><body><nav><ul><li>Home</li><li>Blog</li><li>Courses</li></ul></nav>
<article><h1>What Is a Lot Size in Forex?</h1>
<p>A lot size in forex is the number of currency units you buy or sell in one trade. A standard lot is 100,000 units, so each pip is worth about $10 on EUR/USD.</p>
<ul><li>Standard lot: 100,000 units</li><li>Mini lot: 10,000 units</li><li>Micro lot: 1,000 units</li></ul>
<h2>How much is 0.01 lot in dollars?</h2><p>A 0.01 lot moves about $0.10 per pip. In 2025 our data from 1,200 student accounts showed 64% started with 0.01 lots.</p>
<h2>What lot size should beginners use?</h2><p>According to our risk study, traders risking 1% per trade lasted 3 times longer. Most accounts under $500 should stay at 0.01 to 0.02 lots.</p>
<h2>Lot sizes for gold</h2><p>Gold moves faster, so 0.01 lots on XAU/USD carry about $1 per $1 move in 2026 prices.</p>
<p>At GhostTraders, we teach position sizing before strategy, because the right lot size keeps you trading long enough to learn.</p>
</article><footer><p>© GhostTraders</p></footer></body></html>`;

describe("analyseGeo", () => {
  it("rates a well structured article strong", () => {
    const result = analyseGeo(
      doc(STRONG),
      "https://ghosttraders.co/lot-size",
      "The home of forex education in South Africa.",
    );
    for (const check of result.groups.flatMap((g) => g.checks)) {
      assert.equal(check.rating, "strong", `${check.id}: ${check.found}`);
    }
    assert.equal(result.score, 100);
    assert.equal(result.rating, "strong");
  });

  it("flags a thin page with copied description and no schema", () => {
    const html = `<html><head><title>Services</title><meta name="description" content="Welcome to our site"></head>
      <body><main><h1>Our Services</h1><h2>Excellence</h2><p>We deliver innovative solutions for modern businesses.</p></main></body></html>`;
    const result = analyseGeo(doc(html), "https://example.com/services", "Welcome to our site");
    assert.equal(byId(result, "meta-description").rating, "weak");
    assert.match(byId(result, "meta-description").found, /same meta description as the homepage/);
    assert.equal(byId(result, "schema").rating, "weak");
    assert.equal(byId(result, "open-graph").rating, "weak");
    assert.equal(byId(result, "question-headings").rating, "weak");
    assert.deepEqual(byId(result, "question-headings").examples?.items, ["Excellence"]);
    assert.deepEqual(byId(result, "meta-description").examples?.items, ["Welcome to our site"]);
    assert.equal(
      cleanGeoResult(JSON.parse(JSON.stringify(result)))?.groups[0]?.checks[3]?.examples?.label,
      "Current description",
    );
    assert.equal(byId(result, "answer-first").rating, "weak");
    assert.equal(byId(result, "summary-list").rating, "weak");
    assert.equal(result.rating, "weak");
  });

  it("ignores navigation lists and catches broken schema", () => {
    const html = `<html><head><script type="application/ld+json">{bad json</script></head><body>
      <nav><ul><li>A</li><li>B</li><li>C</li></ul></nav><article><h1>Topic</h1><p>Text.</p></article></body></html>`;
    const result = analyseGeo(doc(html), "https://example.com/x");
    assert.equal(byId(result, "summary-list").rating, "weak");
    assert.match(byId(result, "schema").found, /JSON errors/);
  });

  it("points to the figures that have no source", () => {
    const html = STRONG.replace("According to our risk study, traders", "Traders").replace(
      "our data from 1,200 student accounts showed",
      "about 1,200 accounts showed",
    );
    const check = byId(
      analyseGeo(doc(html), "https://ghosttraders.co/lot-size"),
      "specific-claims",
    );
    assert.equal(check.rating, "developing");
    assert.equal(check.examples?.label, "Figures with no source yet");
    assert.ok(check.examples?.items.some((t) => t.includes("$0.10 per pip")));
  });

  it("marks og:url pointing elsewhere", () => {
    const html = STRONG.replace("https://ghosttraders.co/lot-size/", "https://ghosttraders.co/");
    const result = analyseGeo(doc(html), "https://ghosttraders.co/lot-size", null);
    assert.equal(byId(result, "open-graph").rating, "developing");
    assert.match(byId(result, "open-graph").found, /different page/);
  });
});

describe("helpers", () => {
  it("bands scores", () => {
    assert.equal(ratingFor(39), "weak");
    assert.equal(ratingFor(40), "developing");
    assert.equal(ratingFor(75), "strong");
  });
  it("reads a meta description from raw HTML in either attribute order", () => {
    assert.equal(
      metaDescriptionFromHtml('<meta content="Hi &amp; bye" name="description">'),
      "Hi & bye",
    );
    assert.equal(metaDescriptionFromHtml("<meta name='description' content='One'>"), "One");
    assert.equal(metaDescriptionFromHtml('<meta name="viewport" content="x">'), null);
  });
  it("validates stored results", () => {
    const result = analyseGeo(doc(STRONG), "https://ghosttraders.co/lot-size");
    assert.deepEqual(cleanGeoResult(JSON.parse(JSON.stringify(result))), result);
    assert.equal(cleanGeoResult({ score: 5, groups: [{ id: "level9", checks: [] }] }), null);
  });
});
