import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyGap, cleanKeyword, guessIntent, movement, priorityFor, rankFor } from "./matrix";

describe("competitor keyword matrix", () => {
  it("classifies gaps like the ForgeXD matrix examples", () => {
    assert.equal(classifyGap(null, [2, 3]), "Dominated"); // AI SEO tools
    assert.equal(classifyGap(null, [null, null]), "Untapped");
    assert.equal(classifyGap(9, [4, 5]), "Contest"); // keyword automation software
    assert.equal(classifyGap(6, [3, 5]), "Dominated"); // AI content audit
    assert.equal(classifyGap(3, [10, null]), "Defend"); // small business SEO tools
    assert.equal(classifyGap(2, [1]), "Contest", "a competitor above you is not a hold");
    assert.equal(classifyGap(4, [2]), "Contest");
    assert.equal(classifyGap(15, [12]), "Untapped");
  });

  it("sets priority from volume, intent and gap", () => {
    assert.equal(priorityFor(14800, "Transactional", "Dominated"), "High");
    assert.equal(priorityFor(6500, "Transactional", "Defend"), "High");
    assert.equal(priorityFor(4800, "Informational", "Dominated"), "Mid");
    assert.equal(priorityFor(9000, "Informational", "Dominated"), "Mid");
    assert.equal(priorityFor(9000, "Transactional", "Untapped"), "Mid");
    assert.equal(priorityFor(800, "Transactional", "Dominated"), "Low");
    assert.equal(priorityFor(null, "Transactional", "Dominated"), "Low");
  });

  it("finds a domain's best position, subdomains included", () => {
    const items = [
      { rank: 1, domain: "www.babypips.com", url: "", title: "" },
      { rank: 4, domain: "blog.ghosttraders.co", url: "", title: "" },
      { rank: 7, domain: "ghosttraders.co", url: "", title: "" },
    ];
    assert.equal(rankFor(items, "https://www.ghosttraders.co/"), 4);
    assert.equal(rankFor(items, "babypips.com"), 1);
    assert.equal(rankFor(items, "notghosttraders.co"), null);
  });

  it("guesses intent and cleans keywords", () => {
    assert.equal(guessIntent("best forex broker south africa"), "Transactional");
    assert.equal(guessIntent("what is a pip"), "Informational");
    assert.equal(guessIntent("ghosttraders login", ["ghosttraders"]), "Navigational");
    assert.equal(cleanKeyword("  Forex   Trading <script> "), "forex trading script");
    assert.equal(movement(3, 8), 5);
    assert.equal(movement(null, 8), -93);
    assert.equal(movement(null, null), null);
  });
});
