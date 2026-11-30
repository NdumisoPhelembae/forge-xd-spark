import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";
import {
  cleanAnswers,
  cleanHome,
  cleanPages,
  consistency,
  emptyAnswers,
  parsability,
  profileLinks,
  scanHome,
  scoreCitation,
  type CitationAnswers,
  type PageScan,
} from "./citation";

const doc = (html: string) => new JSDOM(html).window.document;

const HOME = `<!doctype html><html><head><title>ForgeXD</title>
<meta name="description" content="ForgeXD is a digital strategy, design and SEO studio helping ambitious businesses grow online.">
<meta property="og:description" content="ForgeXD: digital strategy, design and SEO studio for ambitious businesses.">
<script type="application/ld+json">{"@graph":[{"@type":"Organization","description":"Digital strategy, design and SEO studio for ambitious businesses.","sameAs":["https://www.linkedin.com/company/forgexd","https://www.youtube.com/@forgexd"]}]}</script>
</head><body><nav>Menu items here</nav><h1>Forge what's next</h1>
<p>We help ambitious businesses grow with strategy, design, development and SEO that work together.</p>
<footer><a href="https://www.reddit.com/user/forgexd">Reddit</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a></footer></body></html>`;

const page = (
  kind: "home" | "article",
  claims: PageScan["claims"],
  s: PageScan["claims"],
  readable: PageScan["readable"] = "strong",
): PageScan => ({
  url: `https://a.com/${kind}`,
  kind,
  title: kind,
  claims,
  structure: [s, s, s, s],
  readable,
  score: 80,
});

const all = (r: "weak" | "developing" | "strong"): CitationAnswers => ({
  ...emptyAnswers(),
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
  platforms: {
    ...emptyAnswers().platforms,
    ...(r === "strong"
      ? { linkedin: "active", youtube: "active", reddit: "active" }
      : r === "developing"
        ? { linkedin: "listed" }
        : {}),
  },
});

const allowAll = { robots: "User-agent: *\nAllow: /", robotsStatus: "found" as const, refused: [] };

describe("Citation Readiness", () => {
  it("reads the homepage descriptions, opening and profile links", () => {
    const home = scanHome(doc(HOME));
    assert.equal(home.h1, "Forge what's next");
    assert.equal(home.descriptions.length, 3);
    assert.match(home.opening, /^We help ambitious businesses/);
    assert.deepEqual(
      home.profiles.map((p) => p.platform),
      ["linkedin", "youtube", "reddit"],
      "share buttons are not profiles",
    );
    assert.equal(consistency(home, all("strong").descriptions).rating, "strong");
    assert.equal(consistency(home, []).rating, "developing", "no outside description caps it");
  });

  it("measures brand parsability from the homepage", () => {
    assert.equal(parsability(scanHome(doc(HOME))).rating, "strong");
    const vague = cleanHome({
      h1: "Unlock your potential",
      opening:
        "We deliver innovative, cutting edge solutions that transform the way the world works.",
      descriptions: [],
    });
    const r = parsability(vague);
    assert.equal(r.rating, "developing");
    assert.match(r.found, /innovative/);
    assert.equal(
      parsability(cleanHome({ h1: "Hi", opening: "", descriptions: [] })).rating,
      "weak",
    );
    assert.equal(parsability(vague).source, "measured");
  });

  it("finds profiles in the schema and links, but not share buttons", () => {
    const links = profileLinks(
      doc(
        `<html><body><a href="https://twitter.com/intent/tweet?text=x">Tweet</a><a href="https://x.com/forgexd">X</a><a href="https://instagram.com/">IG home</a></body></html>`,
      ),
    );
    assert.deepEqual(links, [{ platform: "x", url: "https://x.com/forgexd" }]);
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
      allowAll,
    );
    assert.equal(strong.score, 100);
    assert.deepEqual(strong.priorities, []);
    assert.match(strong.diagnosis, /working together/);
    assert.equal(strong.gates?.crawlers?.rating, "strong");
    assert.equal(strong.measured, 5);

    const weak = scoreCitation(
      [page("home", "weak", "weak"), page("article", "weak", "weak")],
      { h1: "", opening: "", descriptions: [], profiles: [] },
      all("weak"),
    );
    assert.equal(weak.score, 0);
    assert.match(weak.diagnosis, /Foundation problem/);
    assert.deepEqual(weak.priorities, ["parsability", "consistency", "claims"]);
  });

  it("puts access problems first: blocked crawlers or content hidden behind JavaScript", () => {
    const home = scanHome(doc(HOME));
    const pages = [page("home", "strong", "strong"), page("article", "strong", "strong", "weak")];
    const hidden = scoreCitation(pages, home, all("strong"), allowAll);
    assert.equal(hidden.gates?.javascript.rating, "weak");
    assert.match(hidden.diagnosis, /cannot read your site/);
    const blocked = scoreCitation(
      [page("home", "strong", "strong"), page("article", "strong", "strong")],
      home,
      all("strong"),
      { robots: "User-agent: *\nDisallow: /", robotsStatus: "found", refused: [] },
    );
    assert.equal(blocked.gates?.crawlers?.rating, "weak");
    assert.match(blocked.diagnosis, /cannot read your site/);
  });

  it("puts Level 1 gaps before later levels", () => {
    const answers = { ...all("strong"), community: "weak" as const };
    const r = scoreCitation(
      [
        page("home", "strong", "strong"),
        page("article", "weak", "strong"),
        page("article", "strong", "strong"),
      ],
      scanHome(doc(HOME)),
      answers,
    );
    assert.deepEqual(r.priorities, ["claims", "community"]);
    const l3 = r.levels.find((l) => l.id === "level3")!;
    assert.equal(l3.components.find((c) => c.id === "platforms")?.rating, "strong");
    assert.equal(l3.components.find((c) => c.id === "platforms")?.source, "both");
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
    assert.deepEqual(a.platforms, { ...emptyAnswers().platforms, linkedin: "active" });
    assert.deepEqual(a.descriptions, [{ platform: "LinkedIn", text: "hi" }]);
    assert.equal(
      cleanPages([{ claims: "top", structure: [] }, page("article", "weak", "strong")]).length,
      1,
    );
    assert.deepEqual(cleanHome({ profiles: [{ platform: "myspace", url: "x" }] }).profiles, []);
  });
});
