import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cleanProfile,
  isQuestion,
  listeningAvailable,
  parseMentions,
  parseReviews,
  parseToneSplit,
  since,
  suggestPain,
  suggestVolume,
} from "./listening";

describe("social listening: plans", () => {
  it("is on Pro and above only", () => {
    assert.equal(listeningAvailable("free"), false);
    assert.equal(listeningAvailable("starter"), false);
    assert.equal(listeningAvailable("pro"), true);
    assert.equal(listeningAvailable("agency"), true);
  });
});

describe("social listening: mentions", () => {
  const result = {
    items: [
      {
        url: "https://forum.example.com/t/1",
        domain: "www.forum.example.com",
        page_types: ["message-boards"],
        content_info: {
          title: "Is GhostTraders legit?",
          snippet: "Has anyone used it",
          connotation_types: { positive: 0.1, negative: 0.7, neutral: 0.2 },
          sentiment_connotations: { anger: 0.5, sadness: 0.45, fun: 0.1 },
          date_published: "2026-12-01 10:00:00 +00:00",
        },
      },
      {
        url: "https://old.example.com/",
        content_info: { title: "Old", date_published: "2026-10-01" },
      },
    ],
  };
  it("reads title, tone, emotions, page type and date", () => {
    const [m] = parseMentions(result);
    assert.equal(m!.domain, "forum.example.com");
    assert.equal(m!.tone, "negative");
    assert.deepEqual(m!.emotions, ["anger", "sadness"]);
    assert.equal(m!.pageType, "message-boards");
    assert.equal(m!.published, "2026-12-01");
  });
  it("keeps only what is new since a date", () => {
    assert.deepEqual(
      since(parseMentions(result), "2026-11-27").map((m) => m.url),
      ["https://forum.example.com/t/1"],
    );
  });
  it("spots forum titles that are questions", () => {
    assert.equal(isQuestion("Is GhostTraders legit?"), true);
    assert.equal(isQuestion("How do order blocks work"), true);
    assert.equal(isQuestion("My trading journal, week 4"), false);
  });
  it("reads the tone split", () => {
    const t = parseToneSplit({
      positive_connotation_distribution: {
        positive: { total_count: 60 },
        negative: { total_count: 10 },
        neutral: { total_count: 30 },
      },
      sentiment_connotation_distribution: {
        happiness: { total_count: 40 },
        anger: { total_count: 5 },
      },
    });
    assert.deepEqual(t, {
      positive: 60,
      negative: 10,
      neutral: 30,
      emotions: { happiness: 40, anger: 5 },
    });
  });
});

describe("social listening: reviews", () => {
  it("cleans what people paste for each source", () => {
    assert.equal(
      cleanProfile("trustpilot", "https://www.trustpilot.com/review/www.ghosttraders.co"),
      "ghosttraders.co",
    );
    assert.equal(cleanProfile("trustpilot", "not a domain"), null);
    assert.equal(
      cleanProfile(
        "tripadvisor",
        "https://www.tripadvisor.com/Hotel_Review-g312578-d1234-Reviews-X.html?x=1",
      ),
      "Hotel_Review-g312578-d1234-Reviews-X.html",
    );
    assert.equal(
      cleanProfile("app_store", "https://apps.apple.com/za/app/x/id1234567890"),
      "1234567890",
    );
    assert.equal(
      cleanProfile(
        "google_play",
        "https://play.google.com/store/apps/details?id=com.ghost.app&hl=en",
      ),
      "com.ghost.app",
    );
    assert.equal(cleanProfile("google", "  GhostTraders Nelspruit "), "GhostTraders Nelspruit");
  });
  it("reads totals and reviews, with replies from any source", () => {
    const { summary, reviews } = parseReviews({
      title: "GhostTraders",
      rating: { value: 4.6, votes_count: 120 },
      reviews_count: 118,
      items: [
        {
          review_id: "a",
          rating: { value: 1 },
          review_text: "No support after paying",
          timestamp: "2026-11-30 09:00:00 +00:00",
        },
        {
          review_id: "b",
          rating: { value: 2 },
          review_text: "Slow",
          owner_answer: "Sorry, we fixed it",
        },
        {
          id: "c",
          rating: { value: 1 },
          title: "Crashes",
          review_text: "on login",
          responses: [{ text: "Fixed" }],
        },
      ],
    });
    assert.deepEqual(summary, { title: "GhostTraders", rating: 4.6, count: 118 });
    assert.deepEqual(
      reviews.map((r) => [r.id, r.rating, r.answered, r.published]),
      [
        ["a", 1, false, "2026-11-30"],
        ["b", 2, true, null],
        ["c", 1, true, null],
      ],
    );
    assert.equal(reviews[2]!.text, "Crashes. on login");
  });
});

describe("social listening: Friday scoring help", () => {
  it("suggests pain from how often a question comes up", () => {
    const recent = Array.from({ length: 5 }, (_, i) => `How do order blocks work in forex ${i}`);
    assert.equal(suggestPain("How do order blocks work?", recent), 4);
    assert.equal(suggestPain("How do order blocks work?", []), 1);
  });
  it("suggests volume from the site's own impressions on similar searches", () => {
    const searches = [
      { query: "order blocks forex", impressions: 1200 },
      { query: "order block trading", impressions: 300 },
      { query: "lot size", impressions: 9000 },
    ];
    assert.equal(suggestVolume("What are order blocks in forex?", searches), 4);
    assert.equal(suggestVolume("Is copy trading safe?", searches), 1);
  });
});
