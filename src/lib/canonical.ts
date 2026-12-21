// Which requests are sent to another address before the app handles them.

const CANONICAL_HOST = "forgexd.studio";

// ForgeXD moved from forgexd.co.za to forgexd.studio on 8 December 2026 (a
// global domain; .co.za tied the site to South Africa in Google). The old
// domain still reaches this server and answers with a permanent redirect to the
// same page here, except for addresses other systems call directly and that
// must keep working where they are: payment webhooks and other /api calls,
// the AI assistant connector and its sign in (/mcp, /.well-known), Google
// sign ins already in flight (/app/auth), and the audit widget on partner
// sites (/embed.js, /embed/).
const OLD_HOSTS = new Set(["forgexd.co.za", "www.forgexd.co.za"]);
const STAY_ON_OLD_HOST = ["/api/", "/mcp", "/.well-known/", "/app/auth/", "/embed.js", "/embed/"];

// Sends http:// and www. requests to https://forgexd.studio with a permanent
// redirect, so Google sees one copy of every page. Only acts on what the
// hosting proxy reports (X-Forwarded-Proto / Host), so it can never loop:
// with no proxy header, nothing is redirected.
// Pages that moved. Old addresses answer with a permanent redirect.
const MOVED_PATHS: Record<string, string> = {
  "/tools/free-seo-audit": "/tools/free-on-page-seo-audit-tool",
  // The SEO Intelligence draft went live on /seo-intelligence (21 December 2026).
  "/draft": "/seo-intelligence",
};

export function canonicalRedirect(request: Request): Response | null {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]!
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");
  const proto = (request.headers.get("x-forwarded-proto") ?? "")
    .split(",")[0]!
    .trim()
    .toLowerCase();
  const isWww = host === `www.${CANONICAL_HOST}`;
  const isPlainHttp = proto === "http" && (host === CANONICAL_HOST || isWww);
  const url = new URL(request.url);
  const moved = MOVED_PATHS[url.pathname.replace(/\/+$/, "") || "/"];
  const fromOld =
    OLD_HOSTS.has(host) &&
    (request.method === "GET" || request.method === "HEAD") &&
    !STAY_ON_OLD_HOST.some(
      (p) => url.pathname === p.replace(/\/$/, "") || url.pathname.startsWith(p),
    );
  if (!isWww && !isPlainHttp && !moved && !fromOld) return null;
  // One hop: host, protocol and moved path are fixed in the same redirect.
  return new Response(null, {
    status: 301,
    headers: { location: `https://${CANONICAL_HOST}${moved ?? url.pathname}${url.search}` },
  });
}
