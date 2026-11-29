import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";
import {
  cleanAnswers,
  cleanPages,
  consistency,
  emptyAnswers,
  scanHome,
  scoreCitation,
  type CitationAnswers,
  type PageScan,
} from "./citation";

const doc = (html: string) => new JSDOM(html).window.document;

const HOME = `<!doctype html><html><head><title>ForgeXD</title>
<meta name="description" content="ForgeXD is a digital strategy, design and SEO studio helping ambitious businesses grow online.">
<meta property="og:description" content="ForgeXD: digital strategy, design and SEO studio for ambitious businesses.">
<script type="application/ld+json">{"@graph":[{"@type":"Organization","description":"Digital strategy, design and SEO studio for ambitious businesses."}]}</script>
</head><body><nav>Menu items here</nav><h1>Forge what's next</h1>
<p>We help ambitious businesses grow with strategy, design, development and SEO that work together.</p></body></html>`;

const page = (kind: "home" | "article", claims: PageScan["claims"], s: PageScan["claims"]) => ({
  url: `https://a.com/${kind}`,
  kind,
  title: kind,
  claims,
  structure: [s, s, s, s],
});

const all = (r: "weak" | "developing" | "strong"): CitationAnswers => ({
  ...emptyAnswers(),
  parsability: r,
  proof: r,
  corroboration: r,
  community: r,
  pillars: r === "weak" ? [] : ["SEO", "Design", "Strategy"],
  cadence: r === "strong" ? "all" : "some",
  descriptions: [
    {
      platform: "LinkedIn",
      text: "ForgeXD is a digital strategy, design and SEO studio for ambitious businesses.",
    },
  ],
  platforms:
    r === "strong"
      ? { linkedin: "active", youtube: "active", reddit: "active", industry: "none" }
      : r === "developing"
        ? { linkedin: "listed", youtube: "none", reddit: "none", industry: "none" }
        : { linkedin: "none", youtube: "none", reddit: "none", industry: "none" },
});

describe("Citation Readiness", () => {
  it("reads the homepage descriptions and opening", () => {
    const home = scanHome(doc(HOME));
    assert.equal(home.h1, "Forge what's next");
    assert.equal(home.descriptions.length, 3);
    assert.match(home.opening, /^We help ambitious businesses/);
    assert.equal(consistency(home, all("strong").descriptions).rating, "strong");
    assert.equal(consistency(home, []).rating, "developing", "no outside description caps it");
  });

  it("flags descriptions that tell a different story", () => {
    const home = scanHome(doc(HOME));
    const result = consistency(home, [
      {
        platform: "Google Business",
        text: "Plumbing and drain cleaning in Nelspruit, open daily.",
      },
      { platform: "Facebook", text: "Forex trading lessons and signals for beginners." },
    ]);
    assert.equal(result.rating, "weak");
    assert.ok(result.evidence?.some((e) => e.startsWith("Google Business")));
  });

  it("scores all strong, and diagnoses a foundation problem", () => {
    const home = scanHome(doc(HOME));
    const strong = scoreCitation(
      [
        page("home", "strong", "strong"),
        page("article", "strong", "strong"),
        page("article", "strong", "strong"),
      ],
      home,
      all("strong"),
    );
    assert.equal(strong.score, 100);
    assert.deepEqual(strong.priorities, []);
    assert.match(strong.diagnosis, /working together/);

    const weak = scoreCitation(
      [page("home", "weak", "weak"), page("article", "weak", "weak")],
      { h1: "", opening: "", descriptions: [] },
      all("weak"),
    );
    assert.equal(weak.score, 0);
    assert.match(weak.diagnosis, /Foundation problem/);
    assert.deepEqual(weak.priorities, ["parsability", "consistency", "claims"]);
  });

  it("puts Level 1 gaps before later levels", () => {
    const home = scanHome(doc(HOME));
    const answers = {
      ...all("strong"),
      parsability: "developing" as const,
      community: "weak" as const,
    };
    const r = scoreCitation(
      [
        page("home", "strong", "strong"),
        page("article", "strong", "strong"),
        page("article", "strong", "strong"),
      ],
      home,
      answers,
    );
    assert.deepEqual(r.priorities, ["parsability", "community"]);
    const l3 = r.levels.find((l) => l.id === "level3")!;
    assert.equal(l3.components.find((c) => c.id === "platforms")?.rating, "strong");
  });

  it("needs 3 to 4 pillars kept up to be Strong, and one article only is never Strong", () => {
    const home = scanHome(doc(HOME));
    const five = { ...all("strong"), pillars: ["a", "b", "c", "d", "e"] };
    const r = scoreCitation(
      [page("home", "strong", "strong"), page("article", "strong", "strong")],
      home,
      five,
    );
    const comp = (id: string) => r.levels.flatMap((l) => l.components).find((c) => c.id === id)!;
    assert.equal(comp("pillars").rating, "developing");
    assert.equal(comp("structure").rating, "developing");
  });

  it("cleans untrusted answers and pages", () => {
    const a = cleanAnswers({
      parsability: "excellent",
      proof: "strong",
      pillars: ["x", "", 5, "y"],
      platforms: { linkedin: "active", myspace: "active", reddit: "huge" },
      descriptions: [{ platform: "LinkedIn", text: "  hi  " }, { text: "" }],
    });
    assert.equal(a.parsability, null);
    assert.equal(a.proof, "strong");
    assert.deepEqual(a.pillars, ["x", "y"]);
    assert.deepEqual(a.platforms, {
      linkedin: "active",
      youtube: "none",
      reddit: "none",
      industry: "none",
    });
    assert.deepEqual(a.descriptions, [{ platform: "LinkedIn", text: "hi" }]);
    assert.equal(
      cleanPages([{ claims: "top", structure: [] }, page("article", "weak", "strong")]).length,
      1,
    );
  });
});
