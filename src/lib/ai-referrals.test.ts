import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AI_SOURCE_REGEX, assistantFor, cleanPage, summariseAi } from "./ai-referrals";

describe("AI assistant sources", () => {
  it("recognises assistants and ignores look-alikes", () => {
    assert.equal(assistantFor("chatgpt.com"), "ChatGPT");
    assert.equal(assistantFor("chat.openai.com"), "ChatGPT");
    assert.equal(assistantFor("www.perplexity.ai"), "Perplexity");
    assert.equal(assistantFor("claude.ai"), "Claude");
    assert.equal(assistantFor("gemini.google.com"), "Gemini");
    assert.equal(assistantFor("https://copilot.microsoft.com/chats/x"), "Copilot");
    assert.equal(assistantFor("google"), null);
    assert.equal(assistantFor("notchatgpt.com"), null);
    assert.equal(assistantFor("(direct)"), null);
  });

  it("builds a filter regex that matches every assistant host", () => {
    const re = new RegExp(AI_SOURCE_REGEX);
    for (const s of ["chatgpt.com", "perplexity.ai", "claude.ai", "gemini.google.com"])
      assert.ok(re.test(s), s);
  });

  it("groups pages without query strings", () => {
    assert.equal(cleanPage("/guide?utm_source=chatgpt.com"), "/guide");
    assert.equal(cleanPage(""), "(not set)");
    assert.equal(cleanPage("(not set)"), "(not set)");
  });

  it("totals the last 28 days against the 28 before, by assistant and page", () => {
    const s = summariseAi([
      {
        source: "chatgpt.com",
        page: "/guide?utm_source=chatgpt.com",
        range: 0,
        sessions: 6,
        engaged: 4,
        keyEvents: 1,
      },
      { source: "perplexity.ai", page: "/guide", range: 0, sessions: 3, engaged: 2, keyEvents: 0 },
      { source: "chatgpt.com", page: "/pricing", range: 1, sessions: 2, engaged: 1, keyEvents: 0 },
      { source: "google", page: "/guide", range: 0, sessions: 500, engaged: 300, keyEvents: 9 },
    ]);
    assert.equal(s.sessions, 9);
    assert.equal(s.prevSessions, 2);
    assert.equal(s.keyEvents, 1);
    assert.deepEqual(
      s.byAssistant.map((a) => [a.assistant, a.sessions, a.prevSessions]),
      [
        ["ChatGPT", 6, 2],
        ["Perplexity", 3, 0],
      ],
    );
    assert.equal(s.pages[0]?.page, "/guide");
    assert.deepEqual(s.pages[0]?.assistants, ["ChatGPT", "Perplexity"]);
    assert.equal(s.pages[1]?.page, "/pricing");
    assert.equal(s.pages[1]?.sessions, 0);
    // Per assistant visits per page, for the assistant filter.
    assert.deepEqual(s.pages[0]?.byAssistant?.ChatGPT, {
      sessions: 6,
      prevSessions: 0,
      keyEvents: 1,
    });
    assert.deepEqual(s.pages[0]?.byAssistant?.Perplexity, {
      sessions: 3,
      prevSessions: 0,
      keyEvents: 0,
    });
    assert.equal(s.pages[1]?.byAssistant?.ChatGPT?.prevSessions, 2);
  });
});
