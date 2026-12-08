import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  asQuestion,
  chooseModel,
  judgeAnswer,
  knownFor,
  knowsBrand,
  namedCompetitors,
  parseAiMode,
  parseScraper,
  platformsFor,
  QUESTION_LIMIT,
  sameSite,
  siteHost,
  suggestQuestions,
  weekOf,
} from "./ai-answers";

describe("AI answers: plans", () => {
  it("gives Starter ChatGPT and Gemini, Pro and up AI Mode and the known check, Free nothing", () => {
    assert.deepEqual(platformsFor("free"), []);
    assert.deepEqual(platformsFor("starter"), ["chatgpt", "gemini"]);
    assert.deepEqual(platformsFor("pro"), ["chatgpt", "gemini", "ai_mode"]);
    assert.equal(QUESTION_LIMIT.starter, 10);
    assert.equal(QUESTION_LIMIT.pro, 25);
    assert.equal(QUESTION_LIMIT.agency, 30);
    assert.equal(knownFor("starter"), false);
    assert.equal(knownFor("pro"), true);
    assert.equal(knownFor("agency"), true);
  });
  it("puts every day of a week on its Monday", () => {
    assert.equal(weekOf(new Date("2026-12-04T10:00:00Z")), "2026-11-30");
    assert.equal(weekOf(new Date("2026-12-06T23:00:00Z")), "2026-11-30");
    assert.equal(weekOf(new Date("2026-11-30T00:00:00Z")), "2026-11-30");
  });
});

describe("AI answers: reading answers", () => {
  const scraper = {
    markdown: "GhostTraders and BabyPips both teach order blocks.",
    sources: [
      {
        type: "chat_gpt_source",
        url: "https://www.babypips.com/learn",
        domain: "www.babypips.com",
        title: "Learn",
      },
      {
        type: "chat_gpt_source",
        url: "https://ghosttraders.co/order-blocks/",
        domain: "ghosttraders.co",
        title: "OB",
      },
      {
        type: "chat_gpt_source",
        url: "https://ghosttraders.co/order-blocks/",
        domain: "ghosttraders.co",
        title: "OB",
      },
    ],
    brand_entities: [
      { title: "BabyPips", urls: [{ url: "https://babypips.com", domain: "babypips.com" }] },
    ],
    fan_out_queries: [
      "order block forex",
      { query: "How To Trade Order Blocks" },
      "order block forex",
    ],
  };

  it("parses the ChatGPT and Gemini scraper result", () => {
    const p = parseScraper(scraper);
    assert.equal(p.sources.length, 2);
    assert.equal(p.sources[0]!.domain, "babypips.com");
    assert.deepEqual(p.fanout, ["order block forex", "how to trade order blocks"]);
    assert.ok(p.brands.includes("BabyPips"));
  });
  it("finds the citation and its place, and the brand name", () => {
    const j = judgeAnswer(parseScraper(scraper), "ghosttraders.co", ["ghosttraders"]);
    assert.deepEqual(j, { cited: true, citeRank: 2, named: true });
    const other = judgeAnswer(parseScraper(scraper), "forgexd.studio", ["forgexd"]);
    assert.deepEqual(other, { cited: false, citeRank: null, named: false });
  });
  it("counts a brand named without a link as named, not cited", () => {
    const j = judgeAnswer(
      { answer: "Try Ghost Traders for this.", sources: [], brands: [], fanout: [] },
      "ghosttraders.co",
      ["ghost traders"],
    );
    assert.deepEqual(j, { cited: false, citeRank: null, named: true });
  });
  it("parses Google AI Mode references, nested ones included", () => {
    const p = parseAiMode({
      items: [
        {
          type: "ai_overview",
          markdown: "An order block is...",
          items: [
            {
              type: "ai_overview_element",
              references: [
                { domain: "ghosttraders.co", url: "https://ghosttraders.co/a/", title: "A" },
              ],
            },
            {
              type: "ai_overview_expanded_element",
              components: [
                { references: [{ domain: "investopedia.com", url: "https://investopedia.com/x" }] },
              ],
            },
          ],
        },
        { type: "organic", markdown: "ignored" },
      ],
    });
    assert.equal(p.answer, "An order block is...");
    assert.deepEqual(
      p.sources.map((s) => s.domain),
      ["ghosttraders.co", "investopedia.com"],
    );
  });
  it("matches hosts with www and subdomains, not look-alikes", () => {
    assert.equal(siteHost("https://www.GhostTraders.co/path"), "ghosttraders.co");
    assert.equal(sameSite("blog.ghosttraders.co", "ghosttraders.co"), true);
    assert.equal(sameSite("notghosttraders.co", "ghosttraders.co"), false);
  });
});

describe("AI answers: questions and the known check", () => {
  it("suggests question searches first, without brand searches or ones already tracked", () => {
    const s = suggestQuestions(
      [
        { query: "order block", impressions: 900 },
        { query: "what is an order block", impressions: 500 },
        { query: "ghosttraders login", impressions: 800 },
        { query: "best forex course south africa", impressions: 300 },
        { query: "how to trade order blocks", impressions: 200 },
      ],
      ["ghosttraders"],
      ["How to trade order blocks?"],
    );
    assert.deepEqual(s, [
      "What is an order block?",
      "What are the best forex course south africa?",
      "What should I know about order block?",
    ]);
    assert.equal(asQuestion("top forex brokers"), "What are the top forex brokers?");
    assert.deepEqual(
      suggestQuestions(
        [
          { query: "what is a dealing range in trading", impressions: 90 },
          { query: "what is dealing range in trading", impressions: 80 },
          { query: "best fvg trading strategy pdf download", impressions: 70 },
        ],
        [],
        [],
      ),
      ["What is a dealing range in trading?"],
    );
  });
  it("knows the brand only when the answer names it without saying it does not know it", () => {
    assert.equal(
      knowsBrand(
        "GhostTraders is a South African forex education platform.",
        ["ghosttraders"],
        "ghosttraders.co",
      ),
      true,
    );
    assert.equal(
      knowsBrand(
        "I don't have information about GhostTraders.",
        ["ghosttraders"],
        "ghosttraders.co",
      ),
      false,
    );
    assert.equal(knowsBrand("Ghosts are spirits.", ["ghosttraders"], "ghosttraders.co"), false);
  });
  it("picks the newest mid tier model the standard queue takes", () => {
    const list = (names: string[]) => names.map((name) => ({ name, taskPost: true }));
    assert.equal(
      chooseModel(
        "claude",
        list(["claude-opus-5", "claude-sonnet-4-6", "claude-sonnet-5", "claude-haiku-4-5"]),
      ),
      "claude-sonnet-5",
    );
    assert.equal(
      chooseModel("chatgpt", list(["gpt-4.1-mini", "gpt-5", "gpt-5-mini", "o3"])),
      "gpt-5",
    );
    assert.equal(
      chooseModel("gemini", list(["gemini-2.5-pro", "gemini-2.5-flash", "gemini-3-flash"])),
      "gemini-3-flash",
    );
    assert.equal(chooseModel("gemini", list(["gemini-pro-x"])), "gemini-pro-x");
    assert.equal(chooseModel("claude", [{ name: "claude-sonnet-5", taskPost: false }]), null);
  });
  it("finds tracked competitors named in an answer", () => {
    assert.deepEqual(
      namedCompetitors("BabyPips is the best known; FXAcademy too.", [
        "babypips.com",
        "fxacademy.com",
        "ict.io",
      ]),
      ["babypips.com", "fxacademy.com"],
    );
  });
});
