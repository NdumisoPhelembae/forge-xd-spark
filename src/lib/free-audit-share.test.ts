import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeContent, type AuditResult } from "./seo-audit";
import {
  DEFAULT_DAILY_LIMIT,
  MAX_REPORT_BYTES,
  cleanEmail,
  cleanSharedAudit,
  compareAudits,
  dailyReportLimit,
  isReportToken,
  reportSubject,
} from "./free-audit-share";

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i % 40}`).join(" ");

const result = analyzeContent({
  content: `Looking for a plumber in Durban? ${words(200)}`,
  keyphrase: "plumber Durban",
  contentType: "standard",
  seoTitle: "",
  metaDescription: "",
  slug: "",
  html: false,
});

const urlAudit = {
  source: "url",
  content: "<html>the whole page source</html>",
  keyphrase: "plumber Durban",
  contentType: "product",
  seoTitle: "Plumber in Durban",
  metaDescription: "Fast plumbers",
  slug: "plumber-durban",
  url: "example.com/plumber",
  fileName: "draft.docx",
  auditedUrl: "https://example.com/plumber",
  redirectNote: "",
  result,
  savedAt: "2026-12-11T10:00:00.000Z",
};

describe("cleanEmail", () => {
  it("accepts one address and lower cases it", () => {
    assert.equal(cleanEmail("  You@Example.COM "), "you@example.com");
  });
  it("refuses lists, names and junk", () => {
    for (const bad of [
      "",
      "you",
      "you@example",
      "a@b.com, c@d.com",
      "a@b.com;c@d.com",
      "Name <a@b.com>",
      "a b@c.com",
      `${"a".repeat(250)}@b.com`,
      null,
      undefined,
    ])
      assert.equal(cleanEmail(bad), null, String(bad));
  });
});

describe("cleanSharedAudit", () => {
  it("keeps the result and settings but never the pasted or fetched content", () => {
    const stored = cleanSharedAudit(urlAudit);
    assert.ok(stored);
    assert.equal("content" in stored, false);
    assert.equal(JSON.stringify(stored).includes("the whole page source"), false);
    assert.equal(stored.result.score, result.score);
    assert.equal(stored.keyphrase, "plumber Durban");
    assert.equal(stored.contentType, "product");
    // A URL audit has no file name.
    assert.equal(stored.fileName, "");
    assert.equal(stored.auditedUrl, "https://example.com/plumber");
  });

  it("drops page addresses from pasted audits and keeps the file name for uploads", () => {
    const pasted = cleanSharedAudit({ ...urlAudit, source: "paste" });
    assert.equal(pasted?.url, "");
    assert.equal(pasted?.auditedUrl, "");
    assert.equal(pasted?.fileName, "");
    const file = cleanSharedAudit({ ...urlAudit, source: "file" });
    assert.equal(file?.fileName, "draft.docx");
    assert.equal(file?.url, "");
  });

  it("refuses anything that is not a finished audit", () => {
    assert.equal(cleanSharedAudit(null), null);
    assert.equal(cleanSharedAudit("text"), null);
    assert.equal(cleanSharedAudit({ ...urlAudit, result: null }), null);
    assert.equal(cleanSharedAudit({ ...urlAudit, keyphrase: "  " }), null);
    assert.equal(cleanSharedAudit({ ...urlAudit, result: { ...result, score: 140 } }), null);
    assert.equal(cleanSharedAudit({ ...urlAudit, result: { ...result, checks: [] } }), null);
  });

  it("refuses a URL audit whose address is not a web page", () => {
    assert.equal(
      cleanSharedAudit({ ...urlAudit, url: "javascript:alert(1)", auditedUrl: "" }),
      null,
    );
  });

  it("refuses a report that is far too large", () => {
    const huge = {
      ...result,
      outline: Array.from({ length: 4000 }, () => ({
        level: 2,
        text: "x".repeat(100),
        skipped: false,
      })),
    };
    assert.ok(JSON.stringify(huge).length > MAX_REPORT_BYTES);
    assert.equal(cleanSharedAudit({ ...urlAudit, result: huge }), null);
  });

  it("puts a sensible date on a report with a broken one", () => {
    const stored = cleanSharedAudit({ ...urlAudit, savedAt: "yesterday-ish" });
    assert.ok(stored && Number.isFinite(Date.parse(stored.savedAt)));
  });
});

describe("report links", () => {
  it("accepts only the 32 character tokens the server makes", () => {
    assert.equal(isReportToken("A".repeat(32)), true);
    assert.equal(isReportToken("a_b-".repeat(8)), true);
    assert.equal(isReportToken("A".repeat(31)), false);
    assert.equal(isReportToken(`${"A".repeat(31)}/`), false);
  });
  it("names the page by address, file or nothing for pasted content", () => {
    assert.equal(
      reportSubject({ source: "url", url: "a.com", auditedUrl: "https://a.com/", fileName: "" }),
      "https://a.com/",
    );
    assert.equal(
      reportSubject({ source: "file", url: "", auditedUrl: "", fileName: "draft.pdf" }),
      "draft.pdf",
    );
    assert.equal(reportSubject({ source: "paste", url: "", auditedUrl: "", fileName: "" }), "");
  });
});

describe("compareAudits", () => {
  const check = (id: string, status: "pass" | "warning" | "fail" | "info", weight = 5) => ({
    id,
    category: "Keyphrase" as const,
    title: id,
    status,
    message: "",
    priority: 1,
    weight,
  });
  const audit = (score: number, checks: ReturnType<typeof check>[]): AuditResult => ({
    score,
    band: "",
    summary: { pass: 0, warning: 0, fail: 0, info: 0 },
    checks,
    wordCount: 500,
    outline: [],
    social: null,
  });

  it("sorts checks into fixed, still open and new", () => {
    const before = audit(50, [
      check("title", "fail", 9),
      check("meta", "warning", 3),
      check("alt", "pass"),
      check("density", "fail"),
      check("images", "fail"),
    ]);
    const after = audit(72, [
      check("title", "pass", 9),
      check("meta", "warning", 3),
      check("alt", "fail"),
      check("density", "info"),
      check("links", "warning"),
    ]);
    const c = compareAudits(before, after);
    assert.equal(c.change, 22);
    assert.deepEqual(
      c.fixed.map((x) => x.id),
      ["title", "density", "images"],
    );
    assert.deepEqual(
      c.stillOpen.map((x) => x.id),
      ["meta"],
    );
    assert.deepEqual(
      c.newIssues.map((x) => x.id),
      ["alt", "links"],
    );
  });

  it("reports no change for the same audit", () => {
    const c = compareAudits(result, result);
    assert.equal(c.change, 0);
    assert.equal(c.fixed.length, 0);
    assert.equal(c.newIssues.length, 0);
  });
});

describe("dailyReportLimit", () => {
  it("uses the setting when it is a number, else the default", () => {
    assert.equal(dailyReportLimit(undefined), DEFAULT_DAILY_LIMIT);
    assert.equal(dailyReportLimit(""), DEFAULT_DAILY_LIMIT);
    assert.equal(dailyReportLimit("abc"), DEFAULT_DAILY_LIMIT);
    assert.equal(dailyReportLimit("12"), 12);
    assert.equal(dailyReportLimit("0"), 0);
  });
});
