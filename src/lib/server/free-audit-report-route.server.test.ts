// The app's "Email me this report" route: the request checks, the bot field,
// and the answers it gives. Runs without a database or mailbox.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleFreeReportApi, type FreeReportDeps } from "./free-audit-report-route.server";

const audit = {
  source: "url",
  keyphrase: "seo audit",
  contentType: "standard",
  seoTitle: "",
  metaDescription: "",
  slug: "",
  url: "https://example.com/page",
  fileName: "",
  auditedUrl: "https://example.com/page",
  redirectNote: "",
  savedAt: "2026-12-14T10:00:00.000Z",
  result: {
    score: 72,
    band: "Good",
    summary: { pass: 1, warning: 0, fail: 0, info: 0 },
    checks: [
      {
        id: "title",
        category: "Keyphrase",
        title: "Keyphrase in SEO title",
        status: "pass",
        message: "Found.",
        weight: 3,
      },
    ],
  },
};

class LimitError extends Error {}

function deps(over: Partial<FreeReportDeps> = {}) {
  const sent: { email: string; ip: string }[] = [];
  const d: FreeReportDeps = {
    databaseReady: () => true,
    send: async (input) => {
      sent.push({ email: input.email, ip: input.ip });
    },
    visitorMessage: (error) => (error instanceof LimitError ? error.message : null),
    tryLater: "Try later.",
    ...over,
  };
  return { d, sent };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://forgexd.studio/api/free-audit-report", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /api/free-audit-report", () => {
  it("emails a finished audit to the visitor's address", async () => {
    const { d, sent } = deps();
    const res = await handleFreeReportApi(
      post({ email: " Me@Example.com ", audit }, { "x-forwarded-for": "1.2.3.4, 10.0.0.1" }),
      d,
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(sent, [{ email: "me@example.com", ip: "1.2.3.4" }]);
  });

  it("refuses anything but POST", async () => {
    const res = await handleFreeReportApi(
      new Request("https://forgexd.studio/api/free-audit-report"),
      deps().d,
    );
    assert.equal(res.status, 405);
  });

  it("tells a bot it worked and sends nothing", async () => {
    const { d, sent } = deps();
    const res = await handleFreeReportApi(post({ email: "a@b.co", audit, website: "x" }), d);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(sent.length, 0);
  });

  it("asks for a valid address and a finished audit", async () => {
    const bad = await handleFreeReportApi(post({ email: "nope", audit }), deps().d);
    assert.equal(bad.status, 400);
    assert.match(((await bad.json()) as { error: string }).error, /valid email/);
    const noAudit = await handleFreeReportApi(post({ email: "a@b.co" }), deps().d);
    assert.equal(noAudit.status, 400);
    const junk = await handleFreeReportApi(post("{not json"), deps().d);
    assert.equal(junk.status, 400);
  });

  it("passes on limit messages and hides other failures", async () => {
    const limited = await handleFreeReportApi(
      post({ email: "a@b.co", audit }),
      deps({ send: async () => Promise.reject(new LimitError("Too many today.")) }).d,
    );
    assert.equal(limited.status, 429);
    assert.equal(((await limited.json()) as { error: string }).error, "Too many today.");
    const broken = await handleFreeReportApi(
      post({ email: "a@b.co", audit }),
      deps({ send: async () => Promise.reject(new Error("smtp down")) }).d,
    );
    assert.equal(broken.status, 503);
    assert.equal(((await broken.json()) as { error: string }).error, "Try later.");
  });

  it("says try later when the database is not set up", async () => {
    const res = await handleFreeReportApi(
      post({ email: "a@b.co", audit }),
      deps({ databaseReady: () => false }).d,
    );
    assert.equal(res.status, 503);
  });
});
