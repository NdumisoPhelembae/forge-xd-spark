import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeContent } from "./seo-audit";
import { fixListText, readSavedAudit, serialiseAudit, SAVED_CONTENT_MAX } from "./seo-audit-report";

const result = analyzeContent({
  content: "Looking for a plumber in Durban today? We fix leaks and geysers fast across the city.",
  keyphrase: "plumber Durban",
  contentType: "standard",
  seoTitle: "",
  metaDescription: "",
  slug: "",
  html: false,
});

const audit = {
  source: "paste" as const,
  content: "My draft",
  keyphrase: "plumber Durban",
  contentType: "product" as const,
  seoTitle: "Title",
  metaDescription: "Meta",
  slug: "plumber-durban",
  url: "",
  fileName: "",
  auditedUrl: "",
  redirectNote: "",
  result,
  savedAt: "2026-12-11T10:00:00.000Z",
};

describe("Saved audit", () => {
  it("brings back the draft, settings and score after a reload", () => {
    const back = readSavedAudit(serialiseAudit(audit));
    assert.equal(back?.content, "My draft");
    assert.equal(back?.keyphrase, "plumber Durban");
    assert.equal(back?.contentType, "product");
    assert.equal(back?.result?.score, result.score);
    assert.equal(back?.result?.checks.length, result.checks.length);
  });

  it("keeps a draft with no result yet", () => {
    const back = readSavedAudit(serialiseAudit({ ...audit, result: null }));
    assert.equal(back?.content, "My draft");
    assert.equal(back?.result, null);
  });

  it("ignores missing, broken, empty or foreign values", () => {
    assert.equal(readSavedAudit(null), null);
    assert.equal(readSavedAudit("{not json"), null);
    assert.equal(readSavedAudit(JSON.stringify({ version: 2, content: "x" })), null);
    assert.equal(
      readSavedAudit(serialiseAudit({ ...audit, content: "", keyphrase: "", result: null })),
      null,
    );
    const bad = JSON.parse(serialiseAudit(audit));
    bad.source = "elsewhere";
    bad.contentType = "novel";
    bad.result = { score: 400, checks: [] };
    const back = readSavedAudit(JSON.stringify(bad));
    assert.equal(back?.source, "paste");
    assert.equal(back?.contentType, "standard");
    assert.equal(back?.result, null);
  });

  it("trims a very long draft to fit browser storage", () => {
    const long = "a".repeat(SAVED_CONTENT_MAX + 50);
    assert.equal(readSavedAudit(serialiseAudit({ ...audit, content: long }))?.content.length, SAVED_CONTENT_MAX);
  });
});

describe("Copy fix list", () => {
  it("lists the page, keyphrase, score and fixes in order, as plain text", () => {
    const text = fixListText(result, {
      keyphrase: "plumber Durban",
      url: "https://acme.co.za/plumber-durban/",
      checkedAt: new Date("2026-12-11T10:00:00Z"),
    });
    const lines = text.split("\n");
    assert.equal(lines[0], "On page SEO audit by ForgeXD");
    assert.equal(lines[1], "Page: https://acme.co.za/plumber-durban/");
    assert.equal(lines[2], "Focus keyphrase: plumber Durban");
    assert.match(text, /Score: \d+ out of 100 \(Too short to score reliably\)/);
    assert.match(text, /Checked: 11 December 2026/);
    assert.match(text, /\n1\. \[Fix\] Content length: 16 words is too short/);
    assert.match(text, /forgexd\.studio\/tools\/free-on-page-seo-audit-tool$/);
  });

  it("names pasted content when there is no page address", () => {
    assert.match(fixListText(result, { keyphrase: "x" }), /^Page: Pasted content$/m);
  });
});
