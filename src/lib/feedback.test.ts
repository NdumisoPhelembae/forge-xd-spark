// The feedback form's cleaning: only known types and tools, a real message,
// an optional valid email and a bare page path are kept.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_FEEDBACK_MESSAGE, cleanFeedback, cleanFeedbackPage } from "./feedback";
import { overFeedbackLimit } from "./server/feedback.server";

const good = {
  kind: "suggestion",
  tool: "seo-intelligence",
  area: "Visibility Gap",
  page: "/app?x=1#gap",
  message: "  Please add a CSV export to the gap report.  ",
  email: "",
};

describe("cleanFeedback", () => {
  it("keeps a good entry, trimmed, with the page path only", () => {
    const r = cleanFeedback(good);
    assert.ok(r.ok);
    assert.equal(r.value.message, "Please add a CSV export to the gap report.");
    assert.equal(r.value.page, "/app");
    assert.equal(r.value.area, "Visibility Gap");
    assert.equal(r.value.email, null);
  });

  it("refuses an unknown type or tool", () => {
    assert.equal(cleanFeedback({ ...good, kind: "praise" }).ok, false);
    assert.equal(cleanFeedback({ ...good, tool: "elsewhere" }).ok, false);
  });

  it("refuses an empty or too long message", () => {
    assert.equal(cleanFeedback({ ...good, message: " hi " }).ok, false);
    assert.equal(
      cleanFeedback({ ...good, message: "a".repeat(MAX_FEEDBACK_MESSAGE + 1) }).ok,
      false,
    );
  });

  it("keeps a valid email in lower case and refuses a broken one", () => {
    const r = cleanFeedback({ ...good, email: " Me@Example.COM " });
    assert.ok(r.ok);
    assert.equal(r.value.email, "me@example.com");
    assert.equal(cleanFeedback({ ...good, email: "not an email" }).ok, false);
  });

  it("drops control characters from the area and cuts it short", () => {
    const r = cleanFeedback({ ...good, area: `Tab\u0000name ${"x".repeat(80)}` });
    assert.ok(r.ok);
    assert.ok(!r.value.area!.includes("\u0000"));
    assert.ok(r.value.area!.length <= 40);
  });
});

describe("cleanFeedbackPage", () => {
  it("keeps only a site path", () => {
    assert.equal(
      cleanFeedbackPage("/tools/free-on-page-seo-audit-tool"),
      "/tools/free-on-page-seo-audit-tool",
    );
    assert.equal(cleanFeedbackPage("https://evil.example/x"), null);
    assert.equal(cleanFeedbackPage("//evil.example/x"), null);
    assert.equal(cleanFeedbackPage(""), null);
  });
});

describe("overFeedbackLimit", () => {
  it("lets five through in ten minutes, then waits", () => {
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) assert.equal(overFeedbackLimit("10.9.0.1", now), false);
    assert.equal(overFeedbackLimit("10.9.0.1", now), true);
    assert.equal(overFeedbackLimit("10.9.0.1", now + 11 * 60_000), false);
  });
});
