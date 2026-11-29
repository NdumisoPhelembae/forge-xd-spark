import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allPass,
  checkRewrite,
  clickTrigger,
  keywordNearFront,
  serpLayoutWarning,
} from "./ctr-rules";

const good = {
  keyword: "lot size calculator",
  oldTitle: "Lot Size Calculator | GhostTraders",
  oldMeta: "Calculate lot sizes.",
  newTitle: "Lot Size Calculator: Find Your Exact Position Size (2026)",
  newMeta:
    "Use this free lot size calculator to work out your position size from account balance, risk and stop loss in seconds, for forex pairs and gold. Try it now.",
};

describe("SOP-003 rewrite checks", () => {
  it("passes a rewrite that follows every rule", () => {
    const checks = checkRewrite(good);
    assert.equal(allPass(checks), true, JSON.stringify(checks.filter((c) => !c.pass)));
  });
  it("flags length, keyword position, triggers, repeats and dashes", () => {
    const checks = checkRewrite({
      ...good,
      newTitle: "Everything traders should know about using the lot size calculator",
      newMeta: "Everything traders should know about using the lot size calculator - read it",
    });
    const failed = checks.filter((c) => !c.pass).map((c) => c.id);
    assert.ok(failed.includes("title-length"));
    assert.ok(failed.includes("title-keyword"));
    assert.ok(failed.includes("title-trigger"));
    assert.ok(failed.includes("meta-length"));
    assert.ok(failed.includes("meta-not-title"));
    assert.ok(failed.includes("no-dashes"));
  });
  it("requires both the title and the meta to change", () => {
    const checks = checkRewrite({ ...good, newMeta: good.oldMeta });
    assert.equal(checks.find((c) => c.id === "both-changed")?.pass, false);
  });
  it("recognises click triggers and keyword position", () => {
    assert.equal(clickTrigger("Pips Explained in 2026"), "a year");
    assert.equal(clickTrigger("7 Ways to Size a Trade"), "a number");
    assert.equal(clickTrigger("What Is a Pip?"), "a question");
    assert.equal(clickTrigger("Pips for traders"), null);
    assert.equal(keywordNearFront("What is a pip in forex trading", "pip forex"), true);
    assert.equal(
      keywordNearFront("A long winded introduction before the pip forex", "pip forex"),
      false,
    );
  });
  it("warns about the results page when CTR fell and position held", () => {
    assert.equal(
      serpLayoutWarning({ ctr: 0.05, position: 2.1 }, { ctr: 0.03, position: 2.3 }),
      true,
    );
    assert.equal(
      serpLayoutWarning({ ctr: 0.05, position: 2.1 }, { ctr: 0.03, position: 3.4 }),
      false,
    );
  });
});
