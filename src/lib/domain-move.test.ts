// The move from forgexd.co.za to forgexd.studio (8 December 2026): pages on the
// old domain redirect to the same page on the new one, while the addresses other
// systems call directly keep working where they are.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { canonicalRedirect } = await import("./canonical");

const req = (url: string, method = "GET", proto = "https") =>
  new Request(url, {
    method,
    headers: { host: new URL(url).host, "x-forwarded-proto": proto },
  });
const where = (r: Response | null) => r?.headers.get("location") ?? null;

describe("moving to forgexd.studio", () => {
  it("sends old pages to the same page on the new domain, permanently", () => {
    const r = canonicalRedirect(req("https://forgexd.co.za/blog/some-post?x=1"));
    assert.equal(r?.status, 301);
    assert.equal(where(r), "https://forgexd.studio/blog/some-post?x=1");
    assert.equal(
      where(canonicalRedirect(req("https://www.forgexd.co.za/"))),
      "https://forgexd.studio/",
    );
    assert.equal(
      where(canonicalRedirect(req("http://forgexd.co.za/app", "GET", "http"))),
      "https://forgexd.studio/app",
    );
  });

  it("keeps webhooks, the connector, sign ins in flight and the widget on the old domain", () => {
    for (const path of [
      "/api/billing/webhook",
      "/api/health",
      "/mcp",
      "/mcp/oauth/token",
      "/.well-known/oauth-authorization-server",
      "/app/auth/google/callback?code=1",
      "/embed.js?v=3",
      "/embed/seo-audit?theme=light",
    ])
      assert.equal(canonicalRedirect(req(`https://forgexd.co.za${path}`)), null, path);
    assert.equal(canonicalRedirect(req("https://forgexd.co.za/contact", "POST")), null);
  });

  it("leaves the new domain alone, apart from www and http", () => {
    assert.equal(canonicalRedirect(req("https://forgexd.studio/seo-intelligence")), null);
    const draft = canonicalRedirect(req("https://forgexd.studio/draft"));
    assert.equal(draft?.status, 301);
    assert.equal(where(draft), "https://forgexd.studio/seo-intelligence");
    assert.equal(
      where(canonicalRedirect(req("https://www.forgexd.studio/terms"))),
      "https://forgexd.studio/terms",
    );
  });
});
